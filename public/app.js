(() => {
  const STORAGE_KEYS = {
    bot: 'agy_cockpit_bot_username',
    theme: 'agy_cockpit_theme',
    pollMs: 'agy_cockpit_poll_ms',
  };

  const PINNED_ORDER = ['orchestrator', 'fast', 'pro high'];
  const FAMILY_DEFS = [
    { id: 'gemini', label: 'Gemini', pool: 'gemini' },
    { id: 'claude', label: 'Claude', pool: 'claude' },
    { id: 'orchestrator', label: 'Orchestrator', pool: 'orchestrator' },
  ];

  const state = {
    catalog: { models: [], quickCommands: [] },
    serverBotUsername: '',
    localBotUsername: localStorage.getItem(STORAGE_KEYS.bot) || '',
    theme: localStorage.getItem(STORAGE_KEYS.theme) || 'dark',
    pollMs: Number(localStorage.getItem(STORAGE_KEYS.pollMs) ?? 30000),
    openFamily: null,
    payload: null,
    pollTimer: null,
    toastTimer: null,
    isRefreshing: false,
  };

  const els = {
    subtitleText: document.getElementById('subtitleText'),
    refreshBtn: document.getElementById('refreshBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    bannerStack: document.getElementById('bannerStack'),
    statusPill: document.getElementById('statusPill'),
    statusSymbol: document.getElementById('statusSymbol'),
    statusLabel: document.getElementById('statusLabel'),
    snapshotAgeText: document.getElementById('snapshotAgeText'),
    activePoolTag: document.getElementById('activePoolTag'),
    activeModelAlias: document.getElementById('activeModelAlias'),
    activeModelRole: document.getElementById('activeModelRole'),
    activeModelLabel: document.getElementById('activeModelLabel'),
    activeTaskBar: document.getElementById('activeTaskBar'),
    activeTaskTitle: document.getElementById('activeTaskTitle'),
    activeTaskElapsed: document.getElementById('activeTaskElapsed'),
    livenessHint: document.getElementById('livenessHint'),
    engineBadge: document.getElementById('engineBadge'),
    sessionCountBadge: document.getElementById('sessionCountBadge'),
    quotaGrid: document.getElementById('quotaGrid'),
    copyModeHint: document.getElementById('copyModeHint'),
    pinnedGrid: document.getElementById('pinnedGrid'),
    familyGrid: document.getElementById('familyGrid'),
    twoLevelStepHint: document.getElementById('twoLevelStepHint'),
    effortPanel: document.getElementById('effortPanel'),
    effortPanelTitle: document.getElementById('effortPanelTitle'),
    effortGroups: document.getElementById('effortGroups'),
    collapseFamilyBtn: document.getElementById('collapseFamilyBtn'),
    quickGrid: document.getElementById('quickGrid'),
    skillsWrap: document.getElementById('skillsWrap'),
    diagMeta: document.getElementById('diagMeta'),
    rawJsonPre: document.getElementById('rawJsonPre'),
    autoRefreshIndicator: document.getElementById('autoRefreshIndicator'),
    copyToast: document.getElementById('copyToast'),
    toastTitle: document.getElementById('toastTitle'),
    toastCode: document.getElementById('toastCode'),
    manualCopyDialog: document.getElementById('manualCopyDialog'),
    manualCopyArea: document.getElementById('manualCopyArea'),
    settingsDialog: document.getElementById('settingsDialog'),
    botUsernameInput: document.getElementById('botUsernameInput'),
    saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function effectiveBotUsername() {
    return (state.localBotUsername || state.serverBotUsername || '')
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9_]/g, '');
  }

  function formatCommand(cmd, arg = '') {
    const bot = effectiveBotUsername();
    const base = bot ? `${cmd}@${bot}` : cmd;
    return arg ? `${base} ${arg}` : base;
  }

  function formatDurationShort(ms) {
    if (ms === null || !Number.isFinite(ms)) return '未知';
    const sec = Math.max(0, Math.floor(ms / 1000));
    if (sec < 60) return `${sec} 秒`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min} 分 ${sec % 60} 秒`;
    const hr = Math.floor(min / 60);
    const remMin = min % 60;
    if (hr < 24) return `${hr} 小時 ${remMin} 分`;
    const days = Math.floor(hr / 24);
    return `${days} 天 ${hr % 24} 小時`;
  }

  function formatResetCountdown(resetMs) {
    if (!resetMs) return '無重置時間';
    const diff = resetMs - Date.now();
    if (diff <= 0) return '已過重置（待同步）';
    const totalMin = Math.max(1, Math.round(diff / 60000));
    if (totalMin < 60) return `${totalMin} 分後重置`;
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    if (hrs < 24) return `${hrs}h${mins ? mins + 'm' : ''} 後重置`;
    const days = Math.floor(hrs / 24);
    return `${days}天${hrs % 24}h 後重置`;
  }

  function healthText(health) {
    switch (health) {
      case 'healthy': return '● 充裕';
      case 'warn': return '▲ 注意';
      case 'critical': return '◆ 吃緊';
      case 'rolled_over': return '↻ 已重置';
      default: return '— 無資料';
    }
  }

  function statusSymbolFor(liveness) {
    switch (liveness) {
      case 'fresh': return '●';
      case 'busy': return '◉';
      case 'idle': return '◐';
      case 'stale': return '▲';
      case 'busy_overdue': return '⚠';
      default: return '○';
    }
  }

  function inferFamily(model) {
    if (model.family) return model.family;
    if (/^orchestrator/i.test(model.alias)) return 'orchestrator';
    return model.pool === 'claude' ? 'claude' : 'gemini';
  }

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', t === 'light' ? '#f1f5f9' : '#090d16');
  }

  async function copyText(text, triggerEl = null, label = '已複製指令，切回 Telegram 貼上送出') {
    let copied = false;

    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, text.length);
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      if (navigator.vibrate) {
        try { navigator.vibrate(18); } catch { /* ignore */ }
      }
      if (triggerEl) {
        triggerEl.classList.add('copied');
        setTimeout(() => triggerEl.classList.remove('copied'), 1400);
      }
      showToast(label, text);
    } else {
      els.manualCopyArea.value = text;
      if (typeof els.manualCopyDialog.showModal === 'function') {
        els.manualCopyDialog.showModal();
        els.manualCopyArea.focus();
        els.manualCopyArea.select();
      } else {
        window.prompt('請複製以下指令：', text);
      }
    }
  }

  function showToast(title, codeText) {
    els.toastTitle.textContent = title;
    els.toastCode.textContent = codeText;
    els.copyToast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.copyToast.hidden = true;
    }, 2600);
  }

  function renderBanners(payload) {
    const banners = [];
    const meta = payload?.meta || {};
    const analysis = payload?.analysis;

    if (payload?.mode === 'demo') {
      banners.push({
        tone: 'info',
        text: `展示模式：${meta.demoReason || '目前顯示模擬快照'}。請於環境變數設定 GITHUB_REPO 與 GITHUB_TOKEN。`,
      });
    }

    if (meta.degraded && meta.upstreamError) {
      banners.push({
        tone: 'danger',
        text: `上游同步降級（保留上次有效快照）：${meta.upstreamError}`,
      });
    }

    if (!effectiveBotUsername()) {
      banners.push({
        tone: 'warn',
        text: '尚未設定 @機器人名稱；點右上角「設定」填入後，複製指令會自動帶上 @mention。',
      });
    }

    if (analysis?.recommendation) {
      banners.push({
        tone: analysis.recommendation.level === 'warn' ? 'warn' : 'info',
        text: analysis.recommendation.message,
      });
    }

    els.bannerStack.innerHTML = banners
      .map((b) => `<div class="banner" data-tone="${esc(b.tone)}"><span>${esc(b.text)}</span></div>`)
      .join('');
  }

  function renderHero(payload) {
    const a = payload.analysis;
    const meta = payload.meta || {};
    els.subtitleText.textContent =
      payload.mode === 'demo'
        ? `展示模式・Issue #${meta.issueNumber || 7}`
        : `唯讀監看・Issue #${meta.issueNumber || 7}`;

    els.statusPill.dataset.state = a.liveness;
    els.statusSymbol.textContent = statusSymbolFor(a.liveness);
    els.statusLabel.textContent = a.livenessLabel;
    els.livenessHint.textContent = a.livenessHint;

    els.activePoolTag.dataset.pool = a.model.pool;
    els.activePoolTag.textContent = a.model.pool === 'claude' ? 'Claude 池' : 'Gemini 池';
    els.activeModelAlias.textContent = a.model.alias;
    if (a.model.zhRole) {
      els.activeModelRole.textContent = a.model.zhRole;
      els.activeModelRole.hidden = false;
    } else {
      els.activeModelRole.hidden = true;
    }
    els.activeModelLabel.textContent = a.model.id
      ? `${a.model.label} · ${a.model.id}`
      : a.model.label;

    els.engineBadge.textContent = `引擎：${a.engine}`;
    els.sessionCountBadge.textContent =
      a.recentSessionCount !== null ? `續聊：${a.recentSessionCount}` : '續聊：—';

    if (a.activeTask) {
      els.activeTaskBar.hidden = false;
      els.activeTaskBar.dataset.overdue = String(Boolean(a.activeTask.overdue));
      els.activeTaskTitle.textContent = `處理任務 #${a.activeTask.id ?? '?'}`;
    } else {
      els.activeTaskBar.hidden = true;
    }

    updateLiveTimeDisplays();
  }

  function renderQuota(payload) {
    const a = payload.analysis;
    const pools = [a.quota.gemini, a.quota.claude];

    if (!a.quota.available) {
      els.quotaGrid.innerHTML = `
        <div class="card skeleton-card">
          此快照未含雙池額度。可在群組送出 <code>${esc(formatCommand('/usage'))}</code> 查看。
        </div>`;
      return;
    }

    els.quotaGrid.innerHTML = pools
      .map((pool) => {
        const isCurrent = a.model.pool === pool.key;
        const h5 = pool.fiveHour;
        const wk = pool.weekly;
        const h5Tone =
          pool.health === 'critical'
            ? 'critical'
            : pool.health === 'warn'
              ? 'warn'
              : pool.health === 'rolled_over'
                ? 'rolled_over'
                : pool.key;
        const h5Width = h5.rolledOver ? 100 : (h5.remainingPercent ?? 0);
        const wkWidth = wk.rolledOver ? 100 : (wk.remainingPercent ?? 0);

        return `
          <article class="card quota-card" data-active-pool="${isCurrent}">
            <div class="quota-head">
              <div class="quota-name">
                <span class="pool-dot" data-pool="${esc(pool.key)}"></span>
                <span>${esc(pool.key === 'claude' ? 'Claude 池' : 'Gemini 池')}</span>
              </div>
              <span class="health-chip" data-health="${esc(pool.health)}">${esc(healthText(pool.health))}</span>
            </div>

            <div class="bucket-block">
              <div class="bucket-row">
                <span class="bucket-label">5h 額度</span>
                <span class="bucket-pct tabular">${h5.available ? `${h5.remainingPercent}%` : '—'}</span>
              </div>
              <div class="meter">
                <div class="meter-fill" data-tone="${esc(h5Tone)}" style="width: ${h5Width}%"></div>
              </div>
              <div class="bucket-reset tabular" data-reset-ms="${h5.resetMs ?? ''}">
                ${esc(formatResetCountdown(h5.resetMs))}
              </div>
            </div>

            <div class="bucket-block">
              <div class="bucket-row">
                <span class="bucket-label">每週</span>
                <span class="bucket-pct secondary tabular">${wk.available ? `${wk.remainingPercent}%` : '—'}</span>
              </div>
              <div class="meter thin">
                <div class="meter-fill" data-tone="${esc(wk.rolledOver ? 'rolled_over' : pool.key)}" style="width: ${wkWidth}%"></div>
              </div>
              <div class="bucket-reset tabular" data-reset-ms="${wk.resetMs ?? ''}">
                ${esc(formatResetCountdown(wk.resetMs))}
              </div>
            </div>
          </article>`;
      })
      .join('');
  }

  function renderPinnedAndTwoLevel() {
    const currentAlias = state.payload?.analysis?.model?.alias || '';
    const bot = effectiveBotUsername();
    els.copyModeHint.textContent = bot
      ? `點擊直接複製 /model@${bot} <代號>`
      : '點擊直接複製 /model <代號>（建議設定 @機器人）';

    const pinnedModels = PINNED_ORDER
      .map((alias) => state.catalog.models.find((m) => m.alias === alias))
      .filter(Boolean);

    els.pinnedGrid.innerHTML = pinnedModels
      .map((m) => {
        const isCurrent = m.alias === currentAlias;
        const cmdText = formatCommand('/model', m.alias);
        return `
          <button
            type="button"
            class="pinned-btn"
            data-pool="${esc(m.pool)}"
            data-current="${isCurrent}"
            data-copy-text="${esc(cmdText)}"
            data-copy-label="已複製切換至 ${esc(m.zhRole)}（${esc(m.alias)}）"
          >
            <div class="pinned-top">
              <span class="pinned-title">${esc(m.shortLabel || m.zhRole)}</span>
              ${isCurrent ? '<span class="current-badge">使用中</span>' : `<span class="pool-dot" data-pool="${esc(inferFamily(m))}"></span>`}
            </div>
            <span class="pinned-alias">${esc(m.alias)}</span>
          </button>`;
      })
      .join('');

    els.familyGrid.innerHTML = FAMILY_DEFS.map((fam) => {
      const members = state.catalog.models.filter((m) => inferFamily(m) === fam.id);
      const isOpen = state.openFamily === fam.id;
      const hasCurrent = members.some((m) => m.alias === currentAlias);
      return `
        <button
          type="button"
          class="family-btn ${isOpen ? 'open' : ''}"
          role="tab"
          aria-selected="${isOpen}"
          aria-expanded="${isOpen}"
          data-family="${esc(fam.id)}"
        >
          <span class="family-btn-main">
            <span class="pool-dot" data-pool="${esc(fam.pool)}"></span>
            <span class="family-name">${esc(fam.label)}</span>
          </span>
          <span class="family-count">${members.length} 款 ${hasCurrent ? '· 目前' : ''} ${isOpen ? '▴' : '▾'}</span>
        </button>`;
    }).join('');

    if (!state.openFamily) {
      els.effortPanel.hidden = true;
      els.twoLevelStepHint.textContent = '點擊 ≤ 2 次';
      return;
    }

    const activeFam = FAMILY_DEFS.find((f) => f.id === state.openFamily);
    const members = state.catalog.models.filter((m) => inferFamily(m) === state.openFamily);
    els.effortPanel.hidden = false;
    els.effortPanelTitle.textContent = `${activeFam?.label || ''}・選思考程度（點即複製）`;
    els.twoLevelStepHint.textContent = '第 2 步：點選思考程度';

    const groups = new Map();
    for (const m of members) {
      const g = m.subGroup || activeFam?.label || '可選型號';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(m);
    }

    els.effortGroups.innerHTML = [...groups.entries()]
      .map(([groupName, items]) => {
        const buttonsHtml = items
          .map((m) => {
            const isCurrent = m.alias === currentAlias;
            const cmdText = formatCommand('/model', m.alias);
            return `
              <button
                type="button"
                class="effort-btn"
                data-pool="${esc(m.pool)}"
                data-current="${isCurrent}"
                data-copy-text="${esc(cmdText)}"
                data-copy-label="已複製切換至 ${esc(m.zhRole)}（${esc(m.alias)}）"
              >
                <div class="effort-top">
                  <span class="effort-name">${esc(m.effort || m.zhRole)}</span>
                  ${isCurrent ? '<span class="current-badge">目前</span>' : ''}
                </div>
                <span class="effort-sub">${esc(m.alias)} · ${esc(m.note)}</span>
              </button>`;
          })
          .join('');

        return `
          <div>
            ${groups.size > 1 ? `<p class="effort-subgroup-title">${esc(groupName)}</p>` : ''}
            <div class="effort-grid">${buttonsHtml}</div>
          </div>`;
      })
      .join('');
  }

  function renderQuickCommands() {
    els.quickGrid.innerHTML = state.catalog.quickCommands
      .map((q) => {
        const cmdText = formatCommand(q.cmd);
        return `
          <button
            type="button"
            class="quick-btn"
            data-tone="${esc(q.tone)}"
            data-copy-text="${esc(cmdText)}"
            data-copy-label="已複製指令：${esc(q.label)}"
          >
            <span class="quick-label">${esc(q.label)}</span>
            <span class="quick-cmd">${esc(cmdText)}</span>
          </button>`;
      })
      .join('');
  }

  function renderDiagnostics(payload) {
    const a = payload.analysis;
    const meta = payload.meta || {};
    els.skillsWrap.innerHTML =
      a.skills.length > 0
        ? a.skills.map((s) => `<span class="micro-pill">/${esc(s)}</span>`).join('')
        : '<span class="micro-pill">無</span>';

    const rl = meta.rateLimitRemaining !== null && meta.rateLimitRemaining !== undefined
      ? `GitHub 剩餘配額：${meta.rateLimitRemaining}`
      : 'GitHub 配額：—';
    els.diagMeta.textContent =
      `最後檢查：${meta.lastCheckedAt || '—'} ｜ 狀態碼：${meta.lastStatusCode || '—'} ｜ 304 命中：${meta.notModifiedHits || 0} 次 ｜ ${rl}`;
    els.rawJsonPre.textContent = JSON.stringify(a.rawSnapshot, null, 2);
  }

  function updateLiveTimeDisplays() {
    const a = state.payload?.analysis;
    if (!a) return;

    if (a.updatedAtMs) {
      const age = Date.now() - a.updatedAtMs;
      els.snapshotAgeText.textContent = `快照：${formatDurationShort(age)}前`;
    } else {
      els.snapshotAgeText.textContent = '快照時間未知';
    }

    if (a.activeTask?.startedMs) {
      const elapsed = Date.now() - a.activeTask.startedMs;
      els.activeTaskElapsed.textContent = `已執行 ${formatDurationShort(elapsed)}`;
    }

    document.querySelectorAll('[data-reset-ms]').forEach((el) => {
      const ms = Number(el.getAttribute('data-reset-ms'));
      if (Number.isFinite(ms) && ms > 0) {
        el.textContent = formatResetCountdown(ms);
      }
    });
  }

  async function loadCatalog() {
    const res = await fetch('/api/catalog', { cache: 'no-store' });
    const data = await res.json();
    if (data.ok) {
      state.catalog.models = data.models || [];
      state.catalog.quickCommands = data.quickCommands || [];
      state.serverBotUsername = data.botUsername || '';
      renderPinnedAndTwoLevel();
      renderQuickCommands();
    }
  }

  async function refreshSnapshot(force = false) {
    if (state.isRefreshing) return;
    state.isRefreshing = true;
    els.refreshBtn.classList.add('spinning');

    try {
      const res = await fetch(`/api/snapshot${force ? '?force=1' : ''}`, { cache: 'no-store' });
      const data = await res.json();
      if (!data.ok) {
        els.statusPill.dataset.state = 'error';
        els.statusSymbol.textContent = '⚠';
        els.statusLabel.textContent = '讀取失敗';
        els.livenessHint.textContent = data.error || '無法取得 Issue #7 快照';
        return;
      }

      state.payload = data;
      if (data.botUsername) state.serverBotUsername = data.botUsername;
      renderBanners(data);
      renderHero(data);
      renderQuota(data);
      renderPinnedAndTwoLevel();
      renderQuickCommands();
      renderDiagnostics(data);
    } catch (err) {
      els.bannerStack.innerHTML = `<div class="banner" data-tone="danger"><span>網路異常：${esc(err.message)}</span></div>`;
    } finally {
      state.isRefreshing = false;
      els.refreshBtn.classList.remove('spinning');
    }
  }

  function resetPollTimer() {
    clearInterval(state.pollTimer);
    if (state.pollMs > 0) {
      els.autoRefreshIndicator.textContent = `每 ${Math.round(state.pollMs / 1000)} 秒自動檢查`;
      state.pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible') {
          void refreshSnapshot(false);
        }
      }, state.pollMs);
    } else {
      els.autoRefreshIndicator.textContent = '手動更新模式';
    }
  }

  function syncSettingsUI() {
    els.botUsernameInput.value = state.localBotUsername || '';
    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeChoice === state.theme);
    });
    document.querySelectorAll('[data-poll-ms]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.pollMs) === state.pollMs);
    });
  }

  document.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      void copyText(
        copyBtn.getAttribute('data-copy-text'),
        copyBtn,
        copyBtn.getAttribute('data-copy-label') || '已複製到剪貼簿'
      );
      return;
    }

    const shortCmdBtn = e.target.closest('[data-copy-cmd]');
    if (shortCmdBtn) {
      const cmd = formatCommand(shortCmdBtn.getAttribute('data-copy-cmd'));
      void copyText(cmd, shortCmdBtn, `已複製 ${cmd}`);
      return;
    }

    const familyBtn = e.target.closest('.family-btn');
    if (familyBtn) {
      const fam = familyBtn.dataset.family;
      state.openFamily = state.openFamily === fam ? null : fam;
      renderPinnedAndTwoLevel();
      return;
    }

    const themeChoice = e.target.closest('[data-theme-choice]');
    if (themeChoice) {
      applyTheme(themeChoice.dataset.themeChoice);
      syncSettingsUI();
      return;
    }

    const pollChoice = e.target.closest('[data-poll-ms]');
    if (pollChoice) {
      state.pollMs = Number(pollChoice.dataset.pollMs) || 0;
      syncSettingsUI();
    }
  });

  els.collapseFamilyBtn.addEventListener('click', () => {
    state.openFamily = null;
    renderPinnedAndTwoLevel();
  });

  els.refreshBtn.addEventListener('click', () => void refreshSnapshot(true));

  els.settingsBtn.addEventListener('click', () => {
    syncSettingsUI();
    if (typeof els.settingsDialog.showModal === 'function') {
      els.settingsDialog.showModal();
    }
  });

  els.saveSettingsBtn.addEventListener('click', () => {
    const cleanBot = els.botUsernameInput.value
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9_]/g, '');
    state.localBotUsername = cleanBot;
    localStorage.setItem(STORAGE_KEYS.bot, cleanBot);
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
    localStorage.setItem(STORAGE_KEYS.pollMs, String(state.pollMs));
    resetPollTimer();
    renderPinnedAndTwoLevel();
    renderQuickCommands();
    if (state.payload) renderBanners(state.payload);
    els.settingsDialog.close();
    showToast('設定已儲存', cleanBot ? `目前群組指令對象：@${cleanBot}` : '使用伺服器預設機器人名稱');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      updateLiveTimeDisplays();
      if (state.pollMs > 0) void refreshSnapshot(false);
    }
  });

  applyTheme(state.theme);
  resetPollTimer();
  setInterval(updateLiveTimeDisplays, 1000);
  void loadCatalog().then(() => refreshSnapshot(false));
})();
