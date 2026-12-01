import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { codexLimits } from './services/limits.js';

test('codexLimits: окна из последней сессии codex — 5 часов и неделя, проценты и сброс; нет сессий — null', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
  assert.equal(codexLimits(home), null);
  const day = path.join(home, '.codex', 'sessions', '2026', '11', '30');
  fs.mkdirSync(day, { recursive: true });
  const ev = (rl: unknown) =>
    JSON.stringify({ timestamp: '2026-11-30T10:00:00Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: rl } });
  fs.writeFileSync(
    path.join(day, 'rollout-a.jsonl'),
    [
      JSON.stringify({ type: 'session_meta' }),
      ev({ primary: { used_percent: 10, window_minutes: 10080, resets_at: 100 } }),
      ev({
        primary: { used_percent: 43.6, window_minutes: 10080, resets_at: 2000 },
        secondary: { used_percent: 91, window_minutes: 300, resets_at: 1000 },
        plan_type: 'plus',
      }),
    ].join('\n'),
  );
  assert.deepEqual(codexLimits(home), {
    windows: [
      { name: '5 часов', pct: 91, status: 'warn', resetsAt: 1_000_000 },
      { name: 'неделя', pct: 44, status: 'ok', resetsAt: 2_000_000 },
    ],
    at: '2026-11-30T10:00:00Z',
    plan: 'plus',
  });
});
