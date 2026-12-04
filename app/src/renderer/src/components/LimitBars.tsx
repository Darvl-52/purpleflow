// Подвал боковой панели: сколько осталось у агентов и в PurpleSchool — полосками, а не списком инструментов.
// Claude сообщает лимиты только во время хода (ниже порога — без процента: «в норме»), Codex пишет их в свои файлы
// сессий, PurpleSchool — остаток кошелька из аккаунта. Подробности (окна, сброс, тариф) — в подсказке строки.
import { useEffect, useState } from 'react';
import type { AgentLimits, LimitsSnapshot } from '@purpleflow/core';
import { bridge } from '../lib/api';
import { useStore } from '../lib/store';
import { enabledList, shownTools, toolNeeded } from '../lib/tools';
import { plansUrl } from '../lib/billing';
import { trackCta } from '../lib/useBalance';

const NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex' };

const when = (ms?: number) =>
  ms ? new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';

/** Токены коротко: 1,2 млн, 840 тыс. */
function tokens(units: string): string {
  const n = Number(units);
  if (!Number.isFinite(n)) return units;
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} тыс.`;
  return String(n);
}

export function LimitBars() {
  const { state } = useStore();
  const [limits, setLimits] = useState<LimitsSnapshot | null>(null);
  const [ps, setPs] = useState<{ pct: number; left: string; plan?: string } | null>(null);
  const signedIn = Boolean(state.settings?.account);

  useEffect(() => {
    let live = true;
    const load = () => {
      void bridge.core
        .getLimits()
        .then((l) => live && setLimits(l))
        .catch(() => {});
      if (signedIn)
        void bridge.account
          .overview()
          .then((r) => {
            if (live && r.ok && r.data?.balance)
              setPs({ pct: r.data.balance.usedPercentage, left: r.data.balance.remainingUnits, plan: r.data.currentPlan?.title });
          })
          .catch(() => {});
      else setPs(null);
    };
    load();
    // Свежие цифры: после хода (событие ядра), при возврате в окно и раз в минуту.
    const off = bridge.onEvent((e) => e.type === 'limits.updated' && load());
    const t = window.setInterval(load, 60_000);
    window.addEventListener('focus', load);
    return () => {
      live = false;
      off();
      window.clearInterval(t);
      window.removeEventListener('focus', load);
    };
  }, [signedIn]);

  const enabled = enabledList(state.settings?.enabledAgents);
  const agents = (['claude', 'codex'] as const).filter((a) => enabled.includes(a));
  // Инструменты, без которых не работает, — красной пометкой (полоски их не заменяют).
  const missing = shownTools(state.settings?.enabledAgents).filter((t) => {
    const info = state.tools?.[t];
    return info && !(info.path && !info.error) && toolNeeded(t, state.settings?.agents, state.settings?.enabledAgents);
  });

  return (
    <div className="side-limits" aria-label="Лимиты">
      {agents.map((a) => (
        <AgentRow
          key={a}
          name={NAMES[a]}
          data={limits?.[a] ?? null}
          absent={missing.includes(a)}
          tool={state.tools?.[a]?.path ? `${state.tools[a]!.path} ${state.tools[a]!.version ?? ''}`.trim() : ''}
        />
      ))}
      {signedIn && <PurpleSchoolRow ps={ps} />}
      {missing
        .filter((t) => !agents.includes(t as 'claude' | 'codex'))
        .map((t) => (
          <span key={t} className="tool-chip is-bad" title={`${t} не найден — проверьте в настройках`}>
            <i />
            нет {t}
          </span>
        ))}
    </div>
  );
}

/** Строка PurpleSchool: остаток кошелька; кончается или кончился — строка ведёт на тарифы. */
function PurpleSchoolRow({ ps }: { ps: { pct: number; left: string; plan?: string } | null }) {
  const status = ps ? (ps.pct >= 100 || Number(ps.left) <= 0 ? 'out' : ps.pct >= 85 ? 'warn' : 'ok') : 'none';
  const base = ps
    ? `Осталось ${Number(ps.left).toLocaleString('ru-RU')} токенов · израсходовано ${ps.pct}%${ps.plan ? ` · ${ps.plan}` : ''}`
    : 'Загружаю баланс…';
  const row = (title: string) => (
    <Row name="PurpleSchool" pct={ps?.pct ?? null} status={status} value={ps ? tokens(ps.left) : '…'} title={title} />
  );
  if (status !== 'out' && status !== 'warn') return row(base);
  const reason = status === 'out' ? 'balance' : 'low';
  return (
    <a
      className="side-limit-link"
      href={plansUrl('sidebar', reason)}
      target="_blank"
      rel="noreferrer"
      onClick={() => trackCta('click', 'sidebar', reason)}
    >
      {row(`${base}\nНажмите, чтобы пополнить`)}
    </a>
  );
}

/** Строка агента; tool — путь и версия CLI (последней строкой подсказки). */
function AgentRow({ name, data, absent, tool }: { name: string; data: AgentLimits | null; absent: boolean; tool: string }) {
  const tail = tool ? `\n${tool}` : '';
  if (absent) return <Row name={name} pct={null} status="out" value="не найден" title={`${name} не найден — проверьте в настройках`} />;
  if (!data || !data.windows.length)
    return <Row name={name} pct={null} status="none" value="—" title={`${name}: лимиты появятся после первого хода${tail}`} />;
  // Полоска — по самому загруженному окну; окна без процента (Claude ниже порога) — «в норме».
  const top = [...data.windows].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1))[0];
  const worst = data.windows.some((w) => w.status === 'out') ? 'out' : data.windows.some((w) => w.status === 'warn') ? 'warn' : 'ok';
  const title = [
    `${name}${data.plan ? ` · ${data.plan}` : ''}`,
    ...data.windows.map(
      (w) =>
        `${w.name}: ${w.status === 'out' ? 'исчерпан' : w.pct !== null ? `${w.pct}%` : 'в норме'}${w.resetsAt ? `, сброс ${when(w.resetsAt)}` : ''}`,
    ),
    `обновлено ${when(Date.parse(data.at))}`,
    ...(tool ? [tool] : []),
  ].join('\n');
  return (
    <Row
      name={name}
      pct={top.pct}
      status={worst}
      value={worst === 'out' ? 'исчерпан' : top.pct !== null ? `${top.pct}% · ${top.name}` : 'в норме'}
      title={title}
    />
  );
}

function Row({
  name,
  pct,
  status,
  value,
  title,
}: {
  name: string;
  pct: number | null;
  status: 'ok' | 'warn' | 'out' | 'none';
  value: string;
  title: string;
}) {
  return (
    <div className={`side-limit is-${status}`} title={title}>
      <span className="side-limit-name">{name}</span>
      <span className="side-limit-bar" aria-hidden>
        <i style={{ width: `${Math.max(0, Math.min(100, pct ?? (status === 'out' ? 100 : 0)))}%` }} />
      </span>
      <span className="side-limit-value">{value}</span>
    </div>
  );
}
