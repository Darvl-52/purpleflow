import type { CoreCommand, CoreEvent, GateLimitInfo, RunFile } from '@purpleflow/core';
import { presetOf } from './presets';

/**
 * Статистика: какие шаги проходят настройка и задачи. Сервер принимает только события и значения из своего белого
 * списка и отклоняет пачку целиком, если что-то не так, поэтому новое событие или поле сначала добавляется
 * в automation (src/core/purpleflow-event), выкатывается, и только потом начинает отправляться отсюда.
 */
export interface UsageEvent {
  name: string;
  occurredAt: string;
  props?: Record<string, string | number | boolean>;
}

type UsageDraft = Omit<UsageEvent, 'occurredAt'>;

/** Как на сервере: имя модели без пробелов и путей; иное не отправляем — сервер отклонил бы всю пачку. */
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,79}$/;

/** Шаги до первой задачи и причины сбоев — те же списки, что в белом списке сервера. */
export const SETUP_STEPS = [
  'welcome',
  'login',
  'register',
  'key',
  'settings',
  'check',
  'project',
  'project_added',
  'project_skipped',
] as const;
export const SETUP_FAIL_REASONS = ['auth', 'network', 'key', 'tools', 'check', 'project', 'unknown'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export type SetupFailReason = (typeof SETUP_FAIL_REASONS)[number];

/** Событие настройки из окна: только известные шаги и причины, остальное отбрасывается. */
export function usageFromSetup(step: unknown, reason?: unknown): UsageDraft | null {
  if (!(SETUP_STEPS as readonly unknown[]).includes(step)) return null;
  if (reason === undefined) return { name: 'setup_step', props: { step: step as string } };
  const r = (SETUP_FAIL_REASONS as readonly unknown[]).includes(reason) ? (reason as string) : 'unknown';
  return { name: 'setup_failed', props: { step: step as string, reason: r } };
}

/**
 * Команда, которую ядро успешно выполнило. run_started — отдельно, по самому прогону (usageFromRunStart);
 * решения на воротах — событием ядра gate.decided: оно приходит раньше следующих ворот и покрывает автопилот.
 */
export function usageFromCommand(cmd: CoreCommand): UsageDraft | null {
  if (cmd.type === 'run.pr') return { name: 'pr_created', props: { runId: cmd.runId } };
  return null;
}

/** Ворота limit: причина, попытки и что их исчерпало. */
function limitProps(limit: GateLimitInfo | undefined) {
  if (!limit) return {};
  return { cause: limit.cause, attempts: limit.attempts, limit: limit.max, ...(limit.trigger ? { trigger: limit.trigger } : {}) };
}

/** Старт прогона: режим, пресет, агент и модель исполнителя, уровень рассуждений, идёт ли через AI-прокси PurpleSchool. */
export function usageFromRunStart(run: Pick<RunFile, 'id' | 'mode' | 'agents' | 'models' | 'efforts'>, proxy: boolean): UsageDraft {
  const agent = run.agents.executor;
  const model = run.models.executor?.trim() || 'default';
  const effort = run.efforts?.executor;
  return {
    name: 'run_started',
    props: {
      runId: run.id,
      mode: run.mode,
      preset: presetOf(run.agents, run.models),
      agent,
      ...(MODEL_NAME.test(model) ? { model } : {}),
      ...(effort ? { effort } : {}),
      proxy,
    },
  };
}

export function usageFromCoreEvent(e: CoreEvent): UsageDraft | null {
  switch (e.type) {
    case 'gate.waiting':
      return {
        name: 'gate_waiting',
        props: {
          runId: e.runId,
          gate: e.gate,
          ...limitProps(e.limit),
          ...(e.autopilot !== undefined ? { autopilot: e.autopilot } : {}),
        },
      };
    case 'gate.decided':
      return {
        name: 'gate_decided',
        props: { runId: e.runId, gate: e.gate, decision: e.decision, by: e.by, ...limitProps(e.limit) },
      };
    case 'gate.left':
      return { name: 'gate_left', props: { runId: e.runId, gate: e.gate, via: e.via } };
    case 'tests.result':
      return {
        name: 'tests_finished',
        props: { runId: e.runId, passed: e.result.passed, durationMs: Math.max(0, Math.round(e.result.durationMs)) },
      };
    case 'review.result':
      return { name: 'review_finished', props: { runId: e.runId, hasBlocking: e.result.blocking.length > 0 } };
    case 'stage.failed':
      return { name: 'stage_failed', props: { runId: e.runId, stage: e.stage } };
    case 'run.finished':
      return e.status === 'finished' || e.status === 'stopped' || e.status === 'cancelled'
        ? { name: 'run_finished', props: { runId: e.runId, status: e.status, ...(e.reason ? { reason: e.reason } : {}) } }
        : null;
    default:
      return null;
  }
}

/** sent — принято; rejected — сервер отказал, повтор не поможет; failed — стоит повторить позже. */
export type UsageSendResult = 'sent' | 'rejected' | 'failed';

/**
 * Белый список, который сервер уже принимает (automation до review/agy, gate_left, by, trigger и autopilot).
 * Новое поле сначала выкатывается на сервере; пока не выкатилось, пачку с ним сервер отклоняет целиком —
 * тогда событие уходит урезанным до этого списка, а не теряется вместе с соседями по пачке.
 */
const SERVER_RULES: Record<string, Record<string, true | readonly string[]>> = {
  app_opened: {},
  app_first_launch: {},
  setup_completed: {},
  setup_step: { step: true },
  setup_failed: { step: true, reason: true },
  run_started: {
    runId: true,
    mode: ['quick', 'bug', 'task', 'epic', 'refactor'],
    preset: true,
    agent: ['claude', 'codex', 'opencode'],
    model: true,
    effort: true,
    proxy: true,
  },
  gate_waiting: { runId: true, gate: true, cause: true, attempts: true, limit: true },
  gate_decided: { runId: true, gate: true, decision: true },
  tests_finished: { runId: true, passed: true, durationMs: true },
  review_finished: { runId: true, hasBlocking: true },
  stage_failed: { runId: true, stage: true },
  run_finished: { runId: true, status: true, reason: true },
  pr_created: { runId: true },
};

/** Событие в том виде, который примет и старый сервер: то же самое, если урезать нечего; null — такого события он не знает. */
export function downgradeUsage(e: UsageEvent): UsageEvent | null {
  const rules = Object.hasOwn(SERVER_RULES, e.name) ? SERVER_RULES[e.name] : null;
  if (!rules) return null;
  const props = Object.fromEntries(
    Object.entries(e.props ?? {}).filter(([k, v]) => {
      const rule = Object.hasOwn(rules, k) ? rules[k] : undefined;
      return rule === true || (Array.isArray(rule) && rule.includes(v as string));
    }),
  );
  return Object.keys(props).length === Object.keys(e.props ?? {}).length ? e : { ...e, props };
}

const BATCH_SIZE = 50;
const MAX_QUEUED = 500;

export class UsageQueue {
  private items: UsageEvent[] = [];
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly send: (batch: UsageEvent[]) => Promise<UsageSendResult>,
    private readonly downgrade: (e: UsageEvent) => UsageEvent | null = downgradeUsage,
  ) {}

  get size() {
    return this.items.length;
  }

  push(event: UsageEvent) {
    this.items.push(event);
    if (this.items.length > MAX_QUEUED) this.items.shift();
  }

  clear() {
    this.items = [];
  }

  /** Параллельный вызов присоединяется к идущей отправке: одно событие не уйдёт дважды. */
  flush(): Promise<void> {
    this.flushing ??= this.drain().finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async drain() {
    while (this.items.length > 0) {
      const batch = this.items.slice(0, BATCH_SIZE);
      const done = new Set<UsageEvent>();
      const ok = await this.deliver(batch, done);
      // Пока шла отправка, очередь могла быть очищена выключателем.
      this.items = this.items.filter((item) => !done.has(item));
      if (!ok) return;
    }
  }

  /**
   * Сервер отклоняет пачку целиком из-за одного незнакомого поля или значения. Тогда пачка уходит урезанной
   * до того, что он уже принимает, а если и так нет — делится пополам, пока не останется одно плохое событие:
   * выбрасывается только оно. done — отправленные и выброшенные; false — сбой сети, остальное повторим позже.
   */
  private async deliver(batch: UsageEvent[], done: Set<UsageEvent>): Promise<boolean> {
    const result = await this.send(batch);
    if (result === 'failed') return false;
    if (result === 'sent') {
      for (const e of batch) done.add(e);
      return true;
    }
    const lowered = batch.map((e) => this.downgrade(e));
    if (lowered.some((e, i) => e !== batch[i])) {
      const fallback = lowered.filter((e): e is UsageEvent => e !== null);
      const second = fallback.length ? await this.send(fallback) : 'sent';
      if (second === 'failed') return false;
      if (second === 'sent') {
        for (const e of batch) done.add(e);
        return true;
      }
    }
    if (batch.length === 1) {
      done.add(batch[0]);
      return true;
    }
    const mid = Math.ceil(batch.length / 2);
    return (await this.deliver(batch.slice(0, mid), done)) && (await this.deliver(batch.slice(mid), done));
  }
}
