// Лимиты агентов для подвала боковой панели. Claude сообщает о лимитах событиями rate_limit_event во время хода —
// ядро запоминает последнее по каждому окну (limits.json). Codex сам пишет rate_limits в свои файлы сессий
// (~/.codex/sessions/…/rollout-*.jsonl) — читаем последний, так видно и то, что потрачено вне PurpleFlow.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Kernel } from '../kernel.js';
import type { AgentLimitWindow, AgentLimits, LimitsSnapshot } from '../model/limits.js';

const file = (k: Kernel) => path.join(k.opts.dataDir, 'limits.json');

function readSaved(k: Kernel): Partial<Record<'claude', AgentLimits>> {
  try {
    return JSON.parse(fs.readFileSync(file(k), 'utf8')) as Partial<Record<'claude', AgentLimits>>;
  } catch {
    return {};
  }
}

const CLAUDE_WINDOWS: Record<string, string> = { five_hour: '5 часов', seven_day: 'неделя', seven_day_opus: 'неделя, Opus' };

/** Событие лимита Claude из хода: запомнить окно (статус, процент, сброс) и сказать окну. */
export function noteClaudeLimit(
  k: Kernel,
  st: { window: string; status: 'allowed' | 'allowed_warning' | 'rejected'; pct?: number; resetsAt?: number },
): void {
  const saved = readSaved(k);
  const prev = saved.claude?.windows ?? [];
  const name = CLAUDE_WINDOWS[st.window] ?? st.window;
  const w: AgentLimitWindow = {
    name,
    // Ниже порога Claude процент не присылает: «в норме» без числа. Исчерпан — 100%.
    pct: st.status === 'rejected' ? 100 : typeof st.pct === 'number' ? Math.round(st.pct * 100) : null,
    status: st.status === 'rejected' ? 'out' : st.status === 'allowed_warning' ? 'warn' : 'ok',
    ...(st.resetsAt ? { resetsAt: st.resetsAt * 1000 } : {}),
  };
  const windows = [...prev.filter((x) => x.name !== name), w].sort((a, b) => order(a.name) - order(b.name));
  saved.claude = { windows, at: new Date().toISOString() };
  try {
    fs.writeFileSync(file(k), JSON.stringify(saved));
  } catch {
    /* не записали — покажем в следующий раз */
  }
  k.emit({ type: 'limits.updated' });
}
const order = (name: string) => (name.startsWith('5') ? 0 : 1);

/** Последний файл сессии codex: папки год/месяц/день — с конца. */
function latestRollout(root: string): string | null {
  const desc = (d: string) => {
    try {
      return fs.readdirSync(d).sort().reverse();
    } catch {
      return [];
    }
  };
  for (const y of desc(root))
    for (const m of desc(path.join(root, y)))
      for (const d of desc(path.join(root, y, m))) {
        const files = desc(path.join(root, y, m, d)).filter((f) => f.endsWith('.jsonl'));
        if (files.length) {
          // Имя — с временем начала; самый свежий по изменению.
          const full = files.map((f) => path.join(root, y, m, d, f));
          return full.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
        }
      }
  return null;
}

type CodexWindow = { used_percent?: number; window_minutes?: number; resets_at?: number } | null;

/** Окно codex по длительности: 300 минут — «5 часов», 10080 — «неделя». */
function codexWindow(w: CodexWindow): AgentLimitWindow | null {
  if (!w || typeof w.used_percent !== 'number') return null;
  const min = w.window_minutes ?? 0;
  const name =
    min === 300 ? '5 часов' : min === 10080 ? 'неделя' : min >= 1440 ? `${Math.round(min / 1440)} дн.` : `${Math.round(min / 60)} ч`;
  const pct = Math.round(w.used_percent);
  return { name, pct, status: pct >= 100 ? 'out' : pct >= 80 ? 'warn' : 'ok', ...(w.resets_at ? { resetsAt: w.resets_at * 1000 } : {}) };
}

/** Лимиты codex из его последней сессии; нет сессий или записи о лимитах — null. */
export function codexLimits(home = os.homedir()): AgentLimits | null {
  const f = latestRollout(path.join(home, '.codex', 'sessions'));
  if (!f) return null;
  let tail: string;
  try {
    const fd = fs.openSync(f, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 512 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    tail = buf.toString('utf8');
  } catch {
    return null;
  }
  const lines = tail.split('\n').reverse();
  for (const line of lines) {
    if (!line.includes('"rate_limits"')) continue;
    try {
      const ev = JSON.parse(line) as { timestamp?: string; payload?: { rate_limits?: Record<string, unknown> } };
      const rl = ev.payload?.rate_limits;
      if (!rl) continue;
      const windows = [codexWindow(rl.secondary as CodexWindow), codexWindow(rl.primary as CodexWindow)]
        .filter((w): w is AgentLimitWindow => Boolean(w))
        .sort((a, b) => order(a.name) - order(b.name));
      if (!windows.length) return null;
      return {
        windows,
        at: ev.timestamp ?? new Date(fs.statSync(f).mtimeMs).toISOString(),
        ...(rl.plan_type ? { plan: String(rl.plan_type) } : {}),
      };
    } catch {
      /* строка обрезана началом окна чтения */
    }
  }
  return null;
}

export function getLimits(k: Kernel): LimitsSnapshot {
  return { claude: readSaved(k).claude ?? null, codex: codexLimits() };
}
