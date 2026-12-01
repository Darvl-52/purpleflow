/** Окно лимита агента: «5 часов», «неделя»… pct — сколько израсходовано (null — агент не сообщил, «в норме»). */
export interface AgentLimitWindow {
  name: string;
  pct: number | null;
  status: 'ok' | 'warn' | 'out';
  /** Когда сбросится, мс эпохи. */
  resetsAt?: number;
}

export interface AgentLimits {
  windows: AgentLimitWindow[];
  /** Когда узнали (ISO). */
  at: string;
  /** Тариф, если агент его называет (codex: plus, pro…). */
  plan?: string;
}

/** Лимиты агентов для подвала боковой панели; null — данных пока нет. */
export interface LimitsSnapshot {
  claude: AgentLimits | null;
  codex: AgentLimits | null;
}
