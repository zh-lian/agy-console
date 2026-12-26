import { findCatalogModel } from './catalog.mjs';

const FRESH_MS = 30 * 60 * 1000;
const IDLE_MS = 6 * 60 * 60 * 1000;

export function extractSnapshotJson(issueBody) {
  const text = String(issueBody || '').trim();
  if (!text) {
    return { ok: false, error: 'Issue #7 內容為空，尚未收到狀態快照。' };
  }

  const fencedMatches = [...text.matchAll(/```json\s*([\s\S]*?)```/gi)];
  for (let i = fencedMatches.length - 1; i >= 0; i -= 1) {
    const candidate = fencedMatches[i][1].trim();
    try {
      const data = JSON.parse(candidate);
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        return { ok: true, data };
      }
    } catch {
      // try earlier block or fallback
    }
  }

  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) {
    try {
      const data = JSON.parse(text.slice(first, last + 1));
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        return { ok: true, data };
      }
    } catch {
      // fall through
    }
  }

  return { ok: false, error: '無法從 Issue #7 解析出有效的 JSON 快照區塊。' };
}

function parseIsoMs(iso) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function analyzeBucket(bucket, nowMs) {
  if (!bucket || typeof bucket !== 'object') {
    return {
      available: false,
      remainingPercent: null,
      resetTime: null,
      resetMs: null,
      rolledOver: false,
      remainingMs: null,
    };
  }
  const pct =
    typeof bucket.remainingPercent === 'number' && Number.isFinite(bucket.remainingPercent)
      ? Math.max(0, Math.min(100, Math.round(bucket.remainingPercent)))
      : null;
  const resetMs = parseIsoMs(bucket.resetTime);
  const rolledOver = resetMs !== null && nowMs >= resetMs;
  const remainingMs = resetMs !== null ? Math.max(0, resetMs - nowMs) : null;

  return {
    available: pct !== null,
    id: bucket.id || null,
    remainingPercent: pct,
    resetTime: bucket.resetTime || null,
    resetMs,
    rolledOver,
    remainingMs,
  };
}

function analyzePool(key, rawPool, nowMs, warnPercent) {
  const defaultName = key === 'claude' ? 'Claude 池' : 'Gemini 池';
  if (!rawPool || typeof rawPool !== 'object') {
    return {
      key,
      name: defaultName,
      available: false,
      health: 'unknown',
      fiveHour: analyzeBucket(null, nowMs),
      weekly: analyzeBucket(null, nowMs),
    };
  }

  const fiveHour = analyzeBucket(rawPool.fiveHour, nowMs);
  const weekly = analyzeBucket(rawPool.weekly, nowMs);

  let health = 'unknown';
  if (fiveHour.available) {
    if (fiveHour.rolledOver) {
      health = 'rolled_over';
    } else if (fiveHour.remainingPercent < warnPercent) {
      health = 'critical';
    } else if (fiveHour.remainingPercent < 45) {
      health = 'warn';
    } else {
      health = 'healthy';
    }
  } else if (weekly.available) {
    health = weekly.remainingPercent < warnPercent ? 'critical' : 'healthy';
  }

  return {
    key,
    name: rawPool.name || defaultName,
    available: fiveHour.available || weekly.available,
    health,
    fiveHour,
    weekly,
  };
}

export function analyzeSnapshot(raw, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const warnPercent = Number.isFinite(options.warnPercent) ? options.warnPercent : 20;
  const taskTimeoutMinutes = Number.isFinite(options.taskTimeoutMinutes)
    ? options.taskTimeoutMinutes
    : 15;

  const updatedAtMs = parseIsoMs(raw?.updatedAt);
  const ageMs = updatedAtMs !== null ? Math.max(0, nowMs - updatedAtMs) : null;

  const catalogHit = findCatalogModel(raw?.modelAlias || raw?.modelId);
  const activePool = catalogHit?.pool || (/claude/i.test(String(raw?.modelId || '')) ? 'claude' : 'gemini');

  const rawActiveTask = raw?.activeTask && typeof raw.activeTask === 'object' ? raw.activeTask : null;
  const taskStartedMs = parseIsoMs(rawActiveTask?.startedAt);
  const taskElapsedMs = taskStartedMs !== null ? Math.max(0, nowMs - taskStartedMs) : null;
  const isBusy = raw?.status === 'busy' || Boolean(rawActiveTask);
  const isOverdue = isBusy && taskElapsedMs !== null && taskElapsedMs > taskTimeoutMinutes * 60 * 1000;

  let liveness = 'unknown';
  let livenessLabel = '狀態未知';
  let livenessHint = '快照缺少更新時間，請在群組執行 /ping 確認。';

  if (isBusy) {
    if (isOverdue) {
      liveness = 'busy_overdue';
      livenessLabel = '執行逾時警戒';
      livenessHint = `任務已執行超過 ${taskTimeoutMinutes} 分鐘，建議複製 /status 或 /reset 檢查。`;
    } else {
      liveness = 'busy';
      livenessLabel = '執行任務中';
      livenessHint = '家裡電腦正在處理遠端任務，完成後會自動推送最新快照。';
    }
  } else if (ageMs !== null) {
    if (ageMs < FRESH_MS) {
      liveness = 'fresh';
      livenessLabel = '在線・快照新鮮';
      livenessHint = '最近 30 分鐘內有回報事件（事件驅動快照，非持續心跳）。';
    } else if (ageMs < IDLE_MS) {
      liveness = 'idle';
      livenessLabel = '待機・閒置快照';
      livenessHint = '無新任務期間不會主動推送；若要實測主機存活可一鍵複製 /ping。';
    } else {
      liveness = 'stale';
      livenessLabel = '快照偏舊・待驗證';
      livenessHint = '已超過 6 小時未更新快照，主機可能休眠或離線，建議先測 /ping。';
    }
  }

  const geminiPool = analyzePool('gemini', raw?.quota?.gemini, nowMs, warnPercent);
  const claudePool = analyzePool('claude', raw?.quota?.claude, nowMs, warnPercent);

  let recommendation = null;
  const currentPoolObj = activePool === 'claude' ? claudePool : geminiPool;
  const otherPoolObj = activePool === 'claude' ? geminiPool : claudePool;

  if (currentPoolObj.health === 'critical') {
    const otherOk = otherPoolObj.health === 'healthy' || otherPoolObj.health === 'warn' || otherPoolObj.health === 'rolled_over';
    recommendation = {
      level: 'warn',
      targetPool: otherPoolObj.key,
      message: otherOk
        ? `目前使用的 ${currentPoolObj.name} 5 小時額度僅剩 ${currentPoolObj.fiveHour.remainingPercent}%，建議暫時改切 ${otherPoolObj.key === 'claude' ? 'Claude 池（sonnet / opus high）' : 'Gemini 池（fast / pro high / orchestrator）'}。`
        : `目前使用的 ${currentPoolObj.name} 5 小時額度僅剩 ${currentPoolObj.fiveHour.remainingPercent}%，請留意配額重置倒數。`,
    };
  } else if (geminiPool.health === 'rolled_over' || claudePool.health === 'rolled_over') {
    recommendation = {
      level: 'info',
      targetPool: null,
      message: '部分額度視窗的重置時間已過，實際額度可能已回滿；可在群組送出 /usage 同步最新數字。',
    };
  }

  return {
    nowMs,
    updatedAt: raw?.updatedAt || null,
    updatedAtMs,
    ageMs,
    rawStatus: raw?.status || 'unknown',
    liveness,
    livenessLabel,
    livenessHint,
    engine: raw?.engine || 'unknown',
    model: {
      alias: raw?.modelAlias || catalogHit?.alias || 'unknown',
      id: raw?.modelId || catalogHit?.id || '',
      label: raw?.modelLabel || catalogHit?.label || raw?.modelAlias || '未知模型',
      zhRole: catalogHit?.zhRole || '',
      pool: activePool,
    },
    activeTask: rawActiveTask
      ? {
          id: rawActiveTask.id ?? null,
          startedAt: rawActiveTask.startedAt || null,
          startedMs: taskStartedMs,
          elapsedMs: taskElapsedMs,
          overdue: isOverdue,
        }
      : null,
    skills: Array.isArray(raw?.skills) ? raw.skills : [],
    recentSessionCount:
      typeof raw?.recentSessionCount === 'number' ? raw.recentSessionCount : null,
    quota: {
      available: geminiPool.available || claudePool.available,
      warnPercent,
      gemini: geminiPool,
      claude: claudePool,
    },
    recommendation,
    rawSnapshot: raw,
  };
}

export function createDemoSnapshot(nowMs = Date.now()) {
  const iso = (offsetMs) => new Date(nowMs + offsetMs).toISOString();
  return {
    updatedAt: iso(-4 * 60 * 1000),
    status: 'online',
    engine: 'agy',
    modelAlias: 'orchestrator',
    modelId: 'gemini-pro-orchestrator-neon',
    modelLabel: 'Orchestrator (Neon)',
    activeTask: null,
    skills: ['reframe', 'sharpen'],
    recentSessionCount: 14,
    quota: {
      gemini: {
        name: 'Gemini',
        fiveHour: { id: 'gemini-5h', remainingPercent: 72, resetTime: iso(2 * 3600_000 + 25 * 60_000) },
        weekly: { id: 'gemini-weekly', remainingPercent: 84, resetTime: iso(3 * 86400_000 + 5 * 3600_000) },
      },
      claude: {
        name: 'Claude / GPT',
        fiveHour: { id: 'claude-5h', remainingPercent: 18, resetTime: iso(48 * 60_000) },
        weekly: { id: 'claude-weekly', remainingPercent: 61, resetTime: iso(4 * 86400_000 + 11 * 3600_000) },
      },
    },
  };
}
