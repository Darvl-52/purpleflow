import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatFile, CoreCommand, CoreEvent, RunFile } from '@purpleflow/core';
import { codexNeeds, presetOf } from './presets';
import {
  ChatUsageTracker,
  UsageQueue,
  downgradeUsage,
  failureKind,
  usageFromChatCall,
  usageFromProxyToggle,
  usageFromSignIn,
  usageFromCommand,
  usageFromCoreEvent,
  usageFromRunStart,
  usageFromSetup,
  type UsageEvent,
  type UsageSendResult,
} from './usage-events';

const event = (name: string): UsageEvent => ({ name, occurredAt: '2026-11-09T13:00:00.000Z' });

const RID = '5f0a4c1e-8c2d-4a7b-9f3e-2a1b0c9d8e7f';

test('из команд — только PR; решения на воротах пишет ядро', () => {
  const start = {
    type: 'run.start',
    input: { projectPath: '/secret', task: 'секрет', testCommand: 'npm test', mode: 'bug' },
  } as CoreCommand;
  assert.equal(usageFromCommand(start), null, 'run_started — по самому прогону, после старта');
  assert.equal(usageFromCommand({ type: 'gate.reject', runId: RID, comment: 'секрет' }), null);
  assert.equal(usageFromCommand({ type: 'gate.approve', runId: RID }), null);
  assert.deepEqual(usageFromCommand({ type: 'run.pr', runId: RID, base: 'main' }), { name: 'pr_created', props: { runId: RID } });
  assert.equal(usageFromCommand({ type: 'run.stop', runId: RID }), null);
  assert.deepEqual(usageFromCommand({ type: 'run.merge', runId: RID, target: 'main' }), {
    name: 'run_merged',
    props: { runId: RID, via: 'merge' },
  });
  assert.deepEqual(usageFromCommand({ type: 'run.prMerge', runId: RID }), { name: 'run_merged', props: { runId: RID, via: 'pr' } });
});

test('старт прогона: режим, пресет, агент и модель исполнителя, effort, прокси', () => {
  const run = {
    id: RID,
    mode: 'task',
    agents: { planner: 'claude', executor: 'claude', reviewer: 'claude' },
    models: { planner: 'opus', executor: 'sonnet', reviewer: 'opus' },
    efforts: { executor: 'high' },
  } as unknown as RunFile;
  assert.deepEqual(usageFromRunStart(run, true), {
    name: 'run_started',
    props: { runId: RID, mode: 'task', preset: 'optimal', agent: 'claude', model: 'sonnet', effort: 'high', proxy: true },
  });
  // Своя модель с пробелами не уходит: сервер отклонил бы всю пачку. Пустая — модель CLI по умолчанию.
  const own = { ...run, models: { planner: '', executor: 'my local model', reviewer: '' }, efforts: undefined } as unknown as RunFile;
  assert.deepEqual(usageFromRunStart(own, false).props, { runId: RID, mode: 'task', preset: 'custom', agent: 'claude', proxy: false });
  const dflt = { ...run, models: { planner: '', executor: '', reviewer: '' } } as unknown as RunFile;
  assert.equal(usageFromRunStart(dflt, false).props?.model, 'default');
});

test('пресет прогона узнаётся по моделям ролей, в том числе с префиксом прокси', () => {
  const codex = { planner: 'codex', executor: 'codex', reviewer: 'codex' } as const;
  assert.equal(presetOf(codex, { planner: 'gpt-6.1-terra', executor: 'gpt-6-luna', reviewer: 'gpt-6.1-terra' }), 'economy');
  assert.equal(
    presetOf(codex, { planner: 'purpleflow/gpt-6.2-astra', executor: 'purpleflow/gpt-6.2-sol', reviewer: 'purpleflow/gpt-6.2-astra' }),
    'max',
  );
  assert.equal(presetOf(codex, { planner: 'gpt-6-sol', executor: 'gpt-6.1-terra', reviewer: 'gpt-6-sol' }), 'optimal');
  assert.equal(
    presetOf(codex, { planner: 'purpleflow/gpt-6-astra', executor: 'purpleflow/gpt-6-sol', reviewer: 'purpleflow/gpt-6-astra' }),
    'max',
  );
  assert.equal(presetOf({ ...codex, reviewer: 'claude' }, { planner: '', executor: '', reviewer: '' }), 'custom');
  assert.equal(presetOf({ planner: 'opencode', executor: 'opencode', reviewer: 'opencode' }, {}), 'custom');
});

test('события ядра сводятся к разрешённым полям и несут runId', () => {
  const tests = {
    type: 'tests.result',
    runId: RID,
    result: { passed: false, durationMs: 12.6, output: 'секрет', command: 'x' },
  } as unknown as CoreEvent;
  assert.deepEqual(usageFromCoreEvent(tests), { name: 'tests_finished', props: { runId: RID, passed: false, durationMs: 13 } });
  const review = { type: 'review.result', runId: RID, result: { blocking: [{}], notes: [] } } as unknown as CoreEvent;
  assert.deepEqual(usageFromCoreEvent(review), { name: 'review_finished', props: { runId: RID, hasBlocking: true } });
  assert.deepEqual(usageFromCoreEvent({ type: 'stage.failed', runId: RID, stage: 'plan', error: 'секрет' }), {
    name: 'stage_failed',
    props: { runId: RID, stage: 'plan', kind: 'other' },
  });
  assert.deepEqual(
    usageFromCoreEvent({
      type: 'gate.waiting',
      runId: RID,
      gate: 'limit',
      message: 'секрет',
      limit: { cause: 'loop', attempts: 2, max: 3, trigger: 'review' },
      autopilot: true,
    }),
    {
      name: 'gate_waiting',
      props: { runId: RID, gate: 'limit', cause: 'loop', attempts: 2, limit: 3, trigger: 'review', autopilot: true },
    },
  );
  assert.deepEqual(usageFromCoreEvent({ type: 'gate.waiting', runId: RID, gate: 'gate1', autopilot: false }), {
    name: 'gate_waiting',
    props: { runId: RID, gate: 'gate1', autopilot: false },
  });
  assert.deepEqual(
    usageFromCoreEvent({
      type: 'gate.decided',
      runId: RID,
      gate: 'limit',
      decision: 'approve',
      by: 'autopilot',
      limit: { cause: 'attempts', attempts: 3, max: 3, trigger: 'checks' },
    }),
    {
      name: 'gate_decided',
      props: {
        runId: RID,
        gate: 'limit',
        decision: 'approve',
        by: 'autopilot',
        cause: 'attempts',
        attempts: 3,
        limit: 3,
        trigger: 'checks',
      },
    },
  );
  assert.deepEqual(usageFromCoreEvent({ type: 'gate.left', runId: RID, gate: 'limit', via: 'control_replan' }), {
    name: 'gate_left',
    props: { runId: RID, gate: 'limit', via: 'control_replan' },
  });
  assert.deepEqual(usageFromCoreEvent({ type: 'run.finished', runId: RID, status: 'stopped', message: 'секрет', reason: 'stage_failed' }), {
    name: 'run_finished',
    props: { runId: RID, status: 'stopped', reason: 'stage_failed' },
  });
  assert.equal(usageFromCoreEvent({ type: 'agent.output', runId: RID, stage: 'plan', text: 'секрет' }), null);
  assert.equal(usageFromCoreEvent({ type: 'run.finished', runId: RID, status: 'running' }), null);
});

test('шаги настройки из окна: только известные шаги, неизвестная причина — unknown', () => {
  assert.deepEqual(usageFromSetup('welcome'), { name: 'setup_step', props: { step: 'welcome' } });
  assert.deepEqual(usageFromSetup('login', 'network'), { name: 'setup_failed', props: { step: 'login', reason: 'network' } });
  assert.deepEqual(usageFromSetup('check', 'пароль неверный'), { name: 'setup_failed', props: { step: 'check', reason: 'unknown' } });
  assert.equal(usageFromSetup('/Users/anna'), null);
  assert.equal(usageFromSetup(42), null);
});

test('очередь шлёт пачками по 50', async () => {
  const sizes: number[] = [];
  const q = new UsageQueue(async (batch) => (sizes.push(batch.length), 'sent'));
  for (let i = 0; i < 120; i += 1) q.push(event(`e${i}`));
  await q.flush();
  assert.deepEqual(sizes, [50, 50, 20]);
  assert.equal(q.size, 0);
});

test('сбой сети оставляет события, отказ сервера их выбрасывает', async () => {
  let result: UsageSendResult = 'failed';
  const q = new UsageQueue(async () => result);
  q.push(event('a'));
  await q.flush();
  assert.equal(q.size, 1);
  result = 'rejected';
  await q.flush();
  assert.equal(q.size, 0);
});

test('отказ сервера: пачка уходит урезанной до старого белого списка, неизвестное старому серверу — не уходит', () => {
  const at = '2026-11-30T10:00:00.000Z';
  const waiting = {
    name: 'gate_waiting',
    occurredAt: at,
    props: { runId: RID, gate: 'limit', cause: 'attempts', trigger: 'checks', autopilot: true },
  };
  assert.deepEqual(downgradeUsage(waiting), { ...waiting, props: { runId: RID, gate: 'limit', cause: 'attempts' } });
  const agy = { name: 'run_started', occurredAt: at, props: { runId: RID, mode: 'review', agent: 'agy', proxy: true } };
  assert.deepEqual(downgradeUsage(agy)?.props, { runId: RID, proxy: true });
  const plain = { name: 'tests_finished', occurredAt: at, props: { runId: RID, passed: true } };
  assert.equal(downgradeUsage(plain), plain);
  assert.equal(downgradeUsage({ name: 'gate_left', occurredAt: at, props: { via: 'stop' } }), null);
});

test('одно плохое событие не топит пачку: сначала урезанная пачка, затем деление пополам', async () => {
  // Сервер знает только события ok и отклоняет пачку, если в ней есть хоть одно другое.
  const accepted: string[] = [];
  const server = async (batch: UsageEvent[]): Promise<UsageSendResult> => {
    if (batch.some((e) => e.name !== 'ok')) return 'rejected';
    accepted.push(...batch.map((e) => String(e.props?.n)));
    return 'sent';
  };
  // Урезать нечего — сразу делим.
  const q = new UsageQueue(server, (e) => e);
  for (let n = 0; n < 6; n += 1) q.push({ name: n === 3 ? 'bad' : 'ok', occurredAt: 'x', props: { n } });
  await q.flush();
  assert.deepEqual(accepted.sort(), ['0', '1', '2', '4', '5']);
  assert.equal(q.size, 0);

  // Урезанная пачка (без неизвестного события) принята одним запросом.
  accepted.length = 0;
  let calls = 0;
  const q2 = new UsageQueue(
    async (b) => (calls++, server(b)),
    (e) => (e.name === 'bad' ? null : e),
  );
  for (let n = 0; n < 6; n += 1) q2.push({ name: n === 3 ? 'bad' : 'ok', occurredAt: 'x', props: { n } });
  await q2.flush();
  assert.equal(calls, 2);
  assert.deepEqual(accepted.sort(), ['0', '1', '2', '4', '5']);

  // Сбой сети посреди деления — неотправленное остаётся в очереди.
  // Запросы: вся пачка (отказ) → [bad, 1] (отказ) → [bad] (отказ, выброшено) → [1] — сеть упала.
  let left = 3;
  const q3 = new UsageQueue(
    async (b) => (left-- > 0 ? server(b) : 'failed'),
    (e) => e,
  );
  for (let n = 0; n < 4; n += 1) q3.push({ name: n === 0 ? 'bad' : 'ok', occurredAt: 'x', props: { n } });
  await q3.flush();
  assert.equal(q3.size, 3);
});

test('одновременные отправки не дублируют события, переполнение вытесняет старые', async () => {
  let calls = 0;
  const q = new UsageQueue(async () => (calls++, 'sent'));
  q.push(event('a'));
  await Promise.all([q.flush(), q.flush()]);
  assert.equal(calls, 1);

  const stuck = new UsageQueue(async () => 'failed');
  for (let i = 0; i < 501; i += 1) stuck.push(event(`e${i}`));
  assert.equal(stuck.size, 500);
});

test('codexNeeds: GPT-6.2 на codex старше 0.166 — предупреждение; свежий, старая модель или неизвестная версия — нет', () => {
  assert.equal(codexNeeds('gpt-6.2-sol', '0.150.3'), '0.166.0');
  assert.equal(codexNeeds('purpleflow/gpt-6.2-astra', 'codex-cli 0.165.0'), '0.166.0');
  assert.equal(codexNeeds('gpt-6.2-sol', '0.166.0'), null);
  assert.equal(codexNeeds('gpt-6.2-sol', '0.172.0'), null);
  assert.equal(codexNeeds('gpt-6-sol', '0.100.0'), null);
  assert.equal(codexNeeds('gpt-6.2-sol', null), null);
});

test('причина сбоя — категория, текст ошибки не уходит', () => {
  assert.equal(failureKind('claude: Модель «opus» недоступна на пробном балансе. Оформите подписку'), 'trial');
  assert.equal(failureKind('claude: прокси PurpleSchool отклонил ключ. Выберите действующий ключ'), 'auth');
  assert.equal(failureKind('Error: Not logged in · Please run /login'), 'auth');
  assert.equal(failureKind('codex: закончились токены или кредиты на балансе PurpleSchool.'), 'balance');
  assert.equal(failureKind('API Error: 402 Payment Required'), 'balance');
  assert.equal(failureKind('claude: превышен лимит запросов или модель перегружена. Повторите позже.'), 'rate_limit');
  assert.equal(failureKind('529 {"type":"overloaded_error"}'), 'rate_limit');
  assert.equal(failureKind('codex: модель недоступна. Проверьте имя модели'), 'model');
  assert.equal(failureKind('claude: нет соединения с прокси PurpleSchool. Проверьте сеть.'), 'network');
  assert.equal(failureKind('Command timed out after 600000ms'), 'timeout');
  assert.equal(failureKind('claude: TypeError: cannot read /Users/anna/secret'), 'other');
  assert.equal(failureKind(undefined), 'other');
  const e = usageFromCoreEvent({ type: 'stage.failed', runId: RID, stage: 'implement', error: 'API Error: 402 /Users/anna' });
  assert.deepEqual(e, { name: 'stage_failed', props: { runId: RID, stage: 'implement', kind: 'balance' } });
});

const CID = 'chat-mfx2k1a0-3fa9c1';
const chat = (o: Partial<ChatFile> = {}): ChatFile =>
  ({
    id: CID,
    title: 'Секретный проект',
    agent: 'claude',
    model: 'sonnet',
    edits: true,
    projectPath: '/Users/anna/secret',
    createdAt: '',
    updatedAt: '',
    messages: [],
    ...o,
  }) as ChatFile;
const msg = (role: 'user' | 'assistant', extra: object = {}) => ({ id: 'm', role, at: '', text: 'секрет', ...extra });
const upd = (c: ChatFile, busy: boolean): CoreEvent => ({ type: 'chat.updated', chat: c, busy });

test('ходы чата: начало и конец по смене busy, без текста и путей', () => {
  const t = new ChatUsageTracker();
  const first = chat({ messages: [msg('user')] as ChatFile['messages'] });
  assert.deepEqual(
    t.update(upd(first, true), () => true),
    [
      {
        name: 'chat_turn_started',
        props: { chatId: CID, surface: 'chat', agent: 'claude', model: 'sonnet', proxy: true, project: true, first: true },
      },
    ],
  );
  assert.deepEqual(
    t.update(upd(first, true), () => true),
    [],
    'кусок ответа того же хода — не новый ход',
  );
  const done = chat({ messages: [msg('user'), msg('assistant', { durationMs: 4200.4 })] as ChatFile['messages'] });
  assert.deepEqual(
    t.update(upd(done, false), () => true),
    [{ name: 'chat_turn_finished', props: { chatId: CID, surface: 'chat', status: 'ok', durationMs: 4200 } }],
  );
  assert.deepEqual(
    t.update(upd(done, false), () => true),
    [],
  );

  const second = chat({ messages: [msg('user'), msg('assistant'), msg('user')] as ChatFile['messages'] });
  const [started] = t.update(upd(second, true), () => false);
  assert.equal(started.props?.first, false);
  assert.equal(started.props?.proxy, false);
  const failed = chat({
    messages: [
      msg('user'),
      msg('assistant'),
      msg('user'),
      msg('assistant', { error: 'claude: закончились токены /Users/anna' }),
    ] as ChatFile['messages'],
  });
  assert.deepEqual(
    t.update(upd(failed, false), () => true),
    [{ name: 'chat_turn_finished', props: { chatId: CID, surface: 'chat', status: 'error', kind: 'balance' } }],
  );
});

test('ходы «Дизайна» и остановка; удалённый чат забывается', () => {
  const t = new ChatUsageTracker();
  const d = chat({
    design: { file: '/Users/anna/landing.pen' },
    projectPath: undefined,
    model: '',
    messages: [msg('user')] as ChatFile['messages'],
  });
  assert.deepEqual(t.update(upd(d, true), () => true)[0].props, {
    chatId: CID,
    surface: 'design',
    agent: 'claude',
    model: 'default',
    proxy: true,
    project: false,
    first: true,
  });
  const stopped = chat({
    design: d.design,
    messages: [msg('user'), msg('assistant', { stopped: true, error: 'x' })] as ChatFile['messages'],
  });
  assert.deepEqual(t.update(upd(stopped, false), () => true)[0].props, { chatId: CID, surface: 'design', status: 'stopped' });
  t.update(upd(d, true), () => true);
  assert.deepEqual(
    t.update({ type: 'chat.deleted', chatId: CID }, () => true),
    [],
  );
  assert.equal(t.update(upd(d, true), () => true).length, 1, 'после удаления чат начинается заново');
  assert.deepEqual(
    t.update(upd(chat({ id: 'не-чат' }), true), () => true),
    [],
    'чужой id не отправляем',
  );
});

test('действия в чате: коммит, PR, задача, новый макет — без текста', () => {
  assert.deepEqual(usageFromChatCall('chatCommit', [CID, { message: 'секрет', push: true }]), {
    name: 'chat_commit',
    props: { chatId: CID, push: true },
  });
  assert.deepEqual(usageFromChatCall('chatCommit', [CID, { message: 'секрет' }]), {
    name: 'chat_commit',
    props: { chatId: CID, push: false },
  });
  assert.deepEqual(usageFromChatCall('chatOpenPr', [CID, { base: 'main', title: 'секрет', body: '' }]), {
    name: 'chat_pr_created',
    props: { chatId: CID },
  });
  assert.deepEqual(usageFromChatCall('chatToTask', [CID]), { name: 'chat_to_task', props: { chatId: CID } });
  assert.deepEqual(usageFromChatCall('newDesignFile', ['/Users/anna/landing.pen']), { name: 'design_file_created' });
  assert.equal(usageFromChatCall('sendChat', [CID, 'секрет']), null);
  assert.equal(usageFromChatCall('chatCommit', ['/Users/anna', {}]), null);
});

test('старый сервер: новые события чата отбрасываются, kind у stage_failed срезается', () => {
  assert.equal(downgradeUsage({ ...event('chat_turn_started'), props: { chatId: CID } }), null);
  assert.deepEqual(downgradeUsage({ ...event('stage_failed'), props: { runId: RID, stage: 'plan', kind: 'auth' } })?.props, {
    runId: RID,
    stage: 'plan',
  });
});

test('прокси PurpleSchool: событие только на смену; вход — способ и после ли первой настройки', () => {
  assert.equal(usageFromProxyToggle(true, true), null);
  assert.deepEqual(usageFromProxyToggle(true, false), { name: 'proxy_toggled', props: { enabled: false } });
  assert.deepEqual(usageFromProxyToggle(false, true), { name: 'proxy_toggled', props: { enabled: true } });
  assert.deepEqual(usageFromSignIn('register', false), { name: 'account_signed_in', props: { via: 'register', onboarded: false } });
  assert.equal(downgradeUsage({ ...event('run_merged'), props: { runId: RID, via: 'pr' } }), null, 'старый сервер не знает — отбрасываем');
});
