import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_CATALOG, QUICK_COMMANDS, sanitizeBotUsername } from './lib/catalog.mjs';
import { extractSnapshotJson, analyzeSnapshot, createDemoSnapshot } from './lib/snapshot.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');

function loadLocalEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadLocalEnvFile();

const CONFIG = {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  githubRepo: String(process.env.GITHUB_REPO || '').trim(),
  githubToken: String(process.env.GITHUB_TOKEN || '').trim(),
  issueNumber: Number(process.env.GITHUB_ISSUE_NUMBER) || 7,
  botUsername: sanitizeBotUsername(process.env.AGY_BOT_USERNAME || ''),
  warnPercent: Number(process.env.QUOTA_WARN_PERCENT) || 20,
  taskTimeoutMinutes: Number(process.env.TASK_TIMEOUT_MINUTES) || 15,
  minPollIntervalMs: Math.max(3000, Number(process.env.MIN_POLL_INTERVAL_MS) || 15000),
  forceManualCooldownMs: 3000,
  demoMode:
    /^(1|true|yes)$/i.test(String(process.env.DEMO_MODE || '')) ||
    !String(process.env.GITHUB_REPO || '').trim() ||
    !String(process.env.GITHUB_TOKEN || '').trim(),
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const cache = {
  etag: null,
  rawSnapshot: null,
  issueUrl: null,
  issueUpdatedAt: null,
  lastCheckedAt: null,
  lastFetchedMs: 0,
  lastStatusCode: null,
  notModifiedHits: 0,
  rateLimitRemaining: null,
  degraded: false,
  upstreamError: null,
};

let inFlightFetch = null;

async function fetchIssueSnapshotFromGitHub() {
  const url = `https://api.github.com/repos/${CONFIG.githubRepo}/issues/${CONFIG.issueNumber}`;
  const headers = {
    Authorization: `Bearer ${CONFIG.githubToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'agy-mobile-cockpit/2.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (cache.etag) {
    headers['If-None-Match'] = cache.etag;
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10000),
    });

    cache.lastFetchedMs = Date.now();
    cache.lastCheckedAt = new Date(cache.lastFetchedMs).toISOString();
    cache.lastStatusCode = res.status;

    const rl = res.headers.get('x-ratelimit-remaining');
    if (rl !== null) cache.rateLimitRemaining = Number(rl);

    if (res.status === 304) {
      cache.notModifiedHits += 1;
      cache.degraded = false;
      cache.upstreamError = null;
      return;
    }

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        `GitHub API HTTP ${res.status}: ${errBody?.message || '上游請求失敗'}`
      );
    }

    const issue = await res.json();
    const extracted = extractSnapshotJson(issue?.body);
    if (!extracted.ok) {
      throw new Error(extracted.error);
    }

    const newEtag = res.headers.get('etag');
    if (newEtag) cache.etag = newEtag;
    cache.rawSnapshot = extracted.data;
    cache.issueUrl = issue.html_url || null;
    cache.issueUpdatedAt = issue.updated_at || null;
    cache.degraded = false;
    cache.upstreamError = null;
  } catch (err) {
    cache.lastFetchedMs = Date.now();
    cache.lastCheckedAt = new Date(cache.lastFetchedMs).toISOString();
    cache.degraded = true;
    cache.upstreamError = err?.name === 'TimeoutError'
      ? '連線 GitHub API 逾時（10 秒）'
      : String(err?.message || err);
  }
}

async function ensureFreshSnapshot(force = false) {
  if (CONFIG.demoMode) {
    const now = Date.now();
    cache.rawSnapshot = createDemoSnapshot(now);
    cache.lastCheckedAt = new Date(now).toISOString();
    cache.lastStatusCode = 200;
    cache.degraded = false;
    cache.upstreamError = null;
    return;
  }

  const now = Date.now();
  const minGap = force ? CONFIG.forceManualCooldownMs : CONFIG.minPollIntervalMs;
  if (cache.rawSnapshot && now - cache.lastFetchedMs < minGap) {
    return;
  }

  if (!inFlightFetch) {
    inFlightFetch = fetchIssueSnapshotFromGitHub().finally(() => {
      inFlightFetch = null;
    });
  }
  await inFlightFetch;
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'"
  );
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  setSecurityHeaders(res);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function serveStaticFile(req, res, pathname) {
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relPath);

  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    sendJson(res, 403, { ok: false, error: 'Forbidden' });
    return;
  }

  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    sendJson(res, 404, { ok: false, error: 'Not Found' });
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=300';

  setSecurityHeaders(res);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(resolved).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(
      res,
      405,
      { ok: false, error: '本控制台為嚴格唯讀模式（Read-Only），不支援寫入操作。' },
      { Allow: 'GET, HEAD' }
    );
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      readOnly: true,
      mode: CONFIG.demoMode ? 'demo' : 'live',
      issueNumber: CONFIG.issueNumber,
      hasSnapshot: Boolean(cache.rawSnapshot),
      lastCheckedAt: cache.lastCheckedAt,
      degraded: cache.degraded,
    });
    return;
  }

  if (pathname === '/api/catalog') {
    sendJson(res, 200, {
      ok: true,
      readOnly: true,
      botUsername: CONFIG.botUsername,
      models: MODEL_CATALOG,
      quickCommands: QUICK_COMMANDS,
    });
    return;
  }

  if (pathname === '/api/snapshot') {
    const force = url.searchParams.get('force') === '1';
    await ensureFreshSnapshot(force);

    if (!cache.rawSnapshot) {
      sendJson(res, 503, {
        ok: false,
        readOnly: true,
        mode: CONFIG.demoMode ? 'demo' : 'live',
        error: cache.upstreamError || '尚未取得 Issue #7 狀態快照。',
        meta: {
          issueNumber: CONFIG.issueNumber,
          lastCheckedAt: cache.lastCheckedAt,
          degraded: true,
        },
      });
      return;
    }

    const analysis = analyzeSnapshot(cache.rawSnapshot, {
      nowMs: Date.now(),
      warnPercent: CONFIG.warnPercent,
      taskTimeoutMinutes: CONFIG.taskTimeoutMinutes,
    });

    sendJson(res, 200, {
      ok: true,
      readOnly: true,
      mode: CONFIG.demoMode ? 'demo' : 'live',
      botUsername: CONFIG.botUsername,
      meta: {
        issueNumber: CONFIG.issueNumber,
        issueUrl: cache.issueUrl,
        lastCheckedAt: cache.lastCheckedAt,
        lastStatusCode: cache.lastStatusCode,
        notModifiedHits: cache.notModifiedHits,
        rateLimitRemaining: cache.rateLimitRemaining,
        degraded: cache.degraded,
        upstreamError: cache.upstreamError,
        demoReason: CONFIG.demoMode
          ? (!CONFIG.githubRepo || !CONFIG.githubToken
              ? '尚未設定 GITHUB_REPO 或 GITHUB_TOKEN，目前以展示資料呈現'
              : '已啟用 DEMO_MODE 展示資料')
          : null,
      },
      analysis,
    });
    return;
  }

  serveStaticFile(req, res, pathname);
});

server.listen(CONFIG.port, CONFIG.host, () => {
  const modeLabel = CONFIG.demoMode
    ? 'DEMO 展示模式（請設定 GITHUB_REPO 與 GITHUB_TOKEN 切換真實 Issue #7）'
    : `LIVE 唯讀模式（${CONFIG.githubRepo} #${CONFIG.issueNumber}）`;
  console.log(`[AGY Cockpit] 已啟動 http://${CONFIG.host}:${CONFIG.port} | ${modeLabel}`);
});
