import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSnapshotJson, analyzeSnapshot, createDemoSnapshot } from '../lib/snapshot.mjs';
import { formatBotCommand, MODEL_CATALOG, PINNED_ALIASES, MODEL_FAMILIES } from '../lib/catalog.mjs';

test('extractSnapshotJson parses fenced JSON from Issue #7 Markdown', () => {
  const md = [
    '# AGY Live Status Snapshot',
    '- **Status**: online',
    '',
    '```json',
    JSON.stringify({ status: 'online', modelAlias: 'pro high', updatedAt: '2026-12-26T10:00:00.000Z' }),
    '```',
  ].join('\n');

  const res = extractSnapshotJson(md);
  assert.equal(res.ok, true);
  assert.equal(res.data.modelAlias, 'pro high');
});

test('extractSnapshotJson fails gracefully on invalid Markdown', () => {
  const res = extractSnapshotJson('plain text without json');
  assert.equal(res.ok, false);
  assert.match(res.error, /無法/);
});

test('analyzeSnapshot distinguishes fresh, idle, stale, and busy_overdue honestly', () => {
  const now = Date.parse('2026-12-26T12:00:00.000Z');
  const base = createDemoSnapshot(now);

  const fresh = analyzeSnapshot({ ...base, updatedAt: new Date(now - 5 * 60_000).toISOString() }, { nowMs: now });
  assert.equal(fresh.liveness, 'fresh');

  const idle = analyzeSnapshot({ ...base, updatedAt: new Date(now - 2 * 3600_000).toISOString() }, { nowMs: now });
  assert.equal(idle.liveness, 'idle');

  const stale = analyzeSnapshot({ ...base, updatedAt: new Date(now - 8 * 3600_000).toISOString() }, { nowMs: now });
  assert.equal(stale.liveness, 'stale');

  const overdue = analyzeSnapshot(
    {
      ...base,
      status: 'busy',
      activeTask: { id: 27, startedAt: new Date(now - 20 * 60_000).toISOString() },
    },
    { nowMs: now, taskTimeoutMinutes: 15 }
  );
  assert.equal(overdue.liveness, 'busy_overdue');
  assert.equal(overdue.activeTask.overdue, true);
});

test('analyzeSnapshot detects quota rollover and low-quota opposite pool recommendation', () => {
  const now = Date.parse('2026-12-26T12:00:00.000Z');
  const rolled = analyzeSnapshot(
    {
      updatedAt: new Date(now - 3600_000).toISOString(),
      status: 'online',
      modelAlias: 'pro high',
      quota: {
        gemini: {
          name: 'Gemini',
          fiveHour: { remainingPercent: 5, resetTime: new Date(now - 60_000).toISOString() },
          weekly: { remainingPercent: 80, resetTime: new Date(now + 86400_000).toISOString() },
        },
        claude: {
          name: 'Claude / GPT',
          fiveHour: { remainingPercent: 90, resetTime: new Date(now + 3600_000).toISOString() },
          weekly: { remainingPercent: 95, resetTime: new Date(now + 86400_000).toISOString() },
        },
      },
    },
    { nowMs: now }
  );
  assert.equal(rolled.quota.gemini.fiveHour.rolledOver, true);
  assert.equal(rolled.quota.gemini.health, 'rolled_over');

  const lowActive = analyzeSnapshot(
    {
      updatedAt: new Date(now - 60_000).toISOString(),
      status: 'online',
      modelAlias: 'pro high',
      quota: {
        gemini: {
          name: 'Gemini',
          fiveHour: { remainingPercent: 12, resetTime: new Date(now + 3600_000).toISOString() },
          weekly: { remainingPercent: 80, resetTime: new Date(now + 86400_000).toISOString() },
        },
        claude: {
          name: 'Claude / GPT',
          fiveHour: { remainingPercent: 90, resetTime: new Date(now + 3600_000).toISOString() },
          weekly: { remainingPercent: 95, resetTime: new Date(now + 86400_000).toISOString() },
        },
      },
    },
    { nowMs: now, warnPercent: 20 }
  );
  assert.equal(lowActive.quota.gemini.health, 'critical');
  assert.equal(lowActive.recommendation?.targetPool, 'claude');
});

test('v2.1 catalog covers 3 pinned shortcuts and 3 families across all 14 models', () => {
  assert.equal(MODEL_CATALOG.length, 14);
  assert.deepEqual(PINNED_ALIASES, ['orchestrator', 'fast', 'pro high']);
  const pinnedInCatalog = MODEL_CATALOG.filter((m) => m.pinned).map((m) => m.alias).sort();
  assert.deepEqual(pinnedInCatalog, ['fast', 'orchestrator', 'pro high']);

  const validFamilyIds = new Set(MODEL_FAMILIES.map((f) => f.id));
  assert.deepEqual([...validFamilyIds].sort(), ['claude', 'gemini', 'orchestrator']);
  for (const m of MODEL_CATALOG) {
    assert.ok(validFamilyIds.has(m.family), `invalid family for ${m.alias}`);
    assert.ok(m.effort && m.effort.length > 0, `missing effort label for ${m.alias}`);
  }

  assert.equal(formatBotCommand('/model', '@my_agy_bot', 'pro high'), '/model@my_agy_bot pro high');
  assert.equal(formatBotCommand('/model', '', 'orchestrator'), '/model orchestrator');
});
