import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RawNode, RawPen } from '../../../design/src/ops';
import { patchFailed, rememberFailed, runScript } from './designExec';

const mock = (): RawPen => ({
  version: '2.25',
  variables: { ink: { type: 'color', value: '#111111' } },
  children: [
    {
      type: 'frame',
      id: 'home',
      name: 'Главная',
      x: 0,
      y: 0,
      width: 375,
      height: 800,
      layout: 'vertical',
      children: [
        { type: 'text', id: 'ttl', name: 'Title', content: 'Чат', fontSize: 22, fill: '$ink' },
        {
          type: 'frame',
          id: 'card',
          name: 'Card',
          children: [{ type: 'text', id: 'cap', name: 'Caption', content: 'Подпись', fontSize: 11 }],
        },
      ],
    },
    {
      type: 'frame',
      id: 'btn',
      name: 'Button',
      reusable: true,
      x: 0,
      y: -200,
      children: [{ type: 'text', id: 'lbl', name: 'Label', content: 'Ок' }],
    },
  ],
});
const run = (raw: RawPen, code: string, session = 's1') => runScript({ raw, code, session });

test('execute: чтение, обход с отбором и правка в одном вызове; Print — компактными строками', () => {
  const raw = mock();
  const r = run(
    raw,
    `
    const small = Get('home', (n) => n.type === 'text' && n.fontSize < 12 ? n.id : undefined)
    for (const id of small) Update(id, {fontSize: 12})
    Print('мелкий текст:', small.join(','))
    Get('home', (n, c) => { if (n.id === 'card') c.skipChildren(); if (c.depth <= 1) Print(n.id, c.depth, c.screen) })
  `,
  );
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /Готово: правок 1/);
  assert.match(r.text, /мелкий текст: cap/);
  assert.match(r.text, /home 0 home\nttl 1 home\ncard 1 home/);
  assert.equal((raw.children[0].children![1].children![0] as RawNode).fontSize, 12);
  assert.equal(r.applied.length, 1);
});

test('execute: ошибка — строка и откат всех правок вызова; editId-правка чинит скрипт без пересылки', () => {
  const raw = mock();
  const before = JSON.stringify(raw);
  const code = `Update('ttl', {content: 'Новый'})\nInsert('home', {type: 'text', name: 'X', content: 'x'})\nUpdate('nope', {x: 1})`;
  const r = run(raw, code);
  assert.equal(r.ok, false);
  assert.match(r.text, /Нет узла nope\nСтрока 3: Update\('nope'/);
  assert.equal(JSON.stringify(raw), before);
  const id = rememberFailed(code);
  const fixed = patchFailed(id, [{ find: `'nope'`, replace: `'card'` }]);
  const r2 = run(raw, fixed);
  assert.equal(r2.ok, true, r2.text);
  assert.match(r2.text, /Созданы: X → \w+/);
  assert.throws(() => patchFailed(id, [{ find: 'Update', replace: 'Set' }]), /встречается 2 раз/);
});

test('execute: Get — обход с {path} и глубина числом; незнакомый параметр — ошибка, а не обход всего макета', () => {
  const raw = mock();
  const r = run(raw, "Print(Get((n) => n.type === 'text' ? n.id : undefined, {path: 'card'}).join(','))\nPrint(Get('home', 0).children)");
  assert.ok(r.ok, r.text);
  assert.match(r.text, /^cap$/m);
  assert.match(r.text, /^…2$/m);
  const bad = run(raw, "Get((n) => n.id, {pat: 'card'})");
  assert.ok(!bad.ok);
  assert.match(bad.text, /нет параметра pat/);
  assert.match(run(raw, "Get('home', {deep: 1})").text, /нет параметра deep/);
});

test('execute: c.bounds — место на холсте после раскладки, внутри экземпляра тоже; после правки — заново', () => {
  const raw = mock();
  raw.children.push({ type: 'ref', id: 'b1', ref: 'btn', x: 500, y: 40 } as RawNode);
  const r = run(
    raw,
    "const b = (id) => JSON.stringify(Get(id, (n, c) => n.id === id ? c.bounds : undefined)[0])\nPrint(b('home'))\nPrint(Get((n, c) => n.id === 'b1/lbl' ? c.bounds.x : undefined, {resolveInstances: true})[0])\nUpdate('home', {x: 40})\nPrint(b('home'))",
  );
  assert.ok(r.ok, r.text);
  assert.match(r.text, /^\{"x":0,"y":0,"width":375,"height":800\}$/m);
  assert.match(r.text, /^5\d\d(\.\d)?$/m, 'подпись в экземпляре — правее 500');
  assert.match(r.text, /^\{"x":40,"y":0,"width":375,"height":800\}$/m);
});

test('execute: формат со страницами — страница для обхода прозрачна: глубина 0 и c.screen — экраны', () => {
  const m = mock();
  const raw = { ...m, version: '2.26', children: [{ type: 'page', id: 'p1', name: 'Page 1', children: m.children }] } as unknown as RawPen;
  const r = run(
    raw,
    "Print(Get((n, c) => c.depth === 0 ? n.id + '@' + c.bounds.x : undefined).join(','))\nPrint(Get('cap', (n, c) => c.screen)[0])\nPrint(Get('p1', (n, c) => c.depth === 0 ? n.id : undefined).join(','))",
  );
  assert.ok(r.ok, r.text);
  assert.match(r.text, /^home@0,btn@0$/m);
  assert.match(r.text, /^home$/m);
  assert.match(r.text, /^home,btn$/m);
});

test('execute: x = … переживает вызов, const — нет и не мешает повторному объявлению', () => {
  const raw = mock();
  assert.equal(run(raw, `const a = 1\nscreenId = Insert(null, {type: 'frame', name: 'Новый', width: 375, height: 600})`).ok, true);
  const r = run(raw, `const a = 2\nPrint(typeof screenId, Get(screenId, {depth: 0}).name, a)`);
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /string Новый 2/);
  // Другая сессия своих переменных не видит.
  assert.match(run(raw, `Print(typeof screenId)`, 's2').text, /undefined/);
});

test('execute: Copy экрана — новые id, правки потомков по имени и id, место правее; копия компонента — экземпляр', () => {
  const raw = mock();
  const r = run(
    raw,
    `
    s = Copy('home', null, {name: 'Копия', descendants: {Title: {content: '3D'}, cap: {content: 'Новая подпись'}}})
    const t = Get(s, (n) => n.type === 'text' ? n.content : undefined)
    i = Copy('btn', 'home', {descendants: {lbl: {content: 'Создать'}}})
    Print(t.join('|'), Get(i, {depth: 0}).type, Get(s, {depth: 0}).x)
  `,
  );
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /3D\|Новая подпись ref 475/);
  const copy = raw.children.find((n) => n.name === 'Копия')!;
  assert.notEqual(copy.id, 'home');
  assert.notEqual(copy.children![0].id, 'ttl');
  assert.equal(raw.children[0].children![0].content, 'Чат');
  assert.equal(run(raw, `Copy('home', null, {descendants: {Нет: {x: 1}}})`).ok, false);
});

test('execute: повторы → компонент → экземпляры одним вызовом', () => {
  const dock = (i: number, label: string): RawNode => ({
    type: 'frame',
    id: `dock${i}`,
    name: 'Dock',
    children: [
      { type: 'text', id: `t${i}`, content: label },
      { type: 'frame', id: `b${i}`, children: [{ type: 'text', id: `bt${i}`, content: 'Ок' }] },
    ],
  });
  const raw: RawPen = { children: [0, 1, 2].map((i) => ({ type: 'frame', id: `s${i}`, children: [dock(i, `Экран ${i}`)] })) };
  const r = run(
    raw,
    `
    const [g] = Repeats()
    MakeComponent(g.copies[0])
    const res = ToInstances(g.copies[0], g.copies.slice(1))
    Print(g.name, g.copies.length, res.done.length, Object.keys(res.failed).length)
  `,
  );
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /Dock 3 2 0/);
  assert.deepEqual(
    raw.children.map((s) => [s.children![0].type, (s.children![0].descendants as Record<string, { content?: string }>)?.t0?.content]),
    [
      ['frame', undefined],
      ['ref', 'Экран 1'],
      ['ref', 'Экран 2'],
    ],
  );
});

test('execute: песочница — нет process/require, нельзя выйти через constructor, бесконечный цикл останавливается', () => {
  const raw = mock();
  for (const code of [
    `Print(typeof process, typeof require)`,
    `Print.constructor('return process')()`,
    `Get('home').constructor.constructor('return process')()`,
    `try { Update('nope', {}) } catch (e) { e.constructor.constructor('return process')() }`,
  ]) {
    const r = run(raw, code);
    assert.ok(!/object|function/.test(r.text.split('\n').slice(1).join(' ')) || /undefined undefined/.test(r.text), `${code} → ${r.text}`);
    if (code.includes('constructor')) assert.equal(r.ok, false, code);
  }
  const loop = runScript({ raw, code: `while (true) {}`, session: 'loop' });
  assert.equal(loop.ok, false);
  assert.match(loop.text, /дольше/);
});

test('execute: только чтение — правки отклоняются, чтение работает', () => {
  const raw = mock();
  const r = runScript({ raw, code: `Print(Get('ttl', {depth: 0}).content)\nUpdate('ttl', {content: 'x'})`, session: 'ro', readonly: true });
  assert.equal(r.ok, false);
  assert.match(r.text, /только для чтения/);
});

test('execute: большой макет — сотни вставок и обход всего макета быстро', () => {
  // ~60 тыс. узлов: 300 экранов по 200 узлов.
  const raw: RawPen = {
    children: Array.from({ length: 300 }, (_, s) => ({
      type: 'frame',
      id: `S${s}`,
      x: s * 500,
      y: 0,
      width: 375,
      height: 800,
      children: Array.from({ length: 40 }, (_, r) => ({
        type: 'frame',
        id: `S${s}r${r}`,
        children: Array.from({ length: 4 }, (_, k) => ({ type: 'text', id: `S${s}r${r}t${k}`, content: `Текст ${k}`, fontSize: 10 + k })),
      })),
    })),
  };
  const t0 = performance.now();
  const r = run(
    raw,
    `
    const screen = Insert(null, {type: 'frame', name: 'Новый', width: 375, height: 800, layout: 'vertical'})
    for (let i = 0; i < 400; i++) Insert(screen, {type: 'text', name: 'Row ' + i, content: 'Строка ' + i})
    const n = Get((x) => x.type === 'text' && x.fontSize === 10 ? 1 : undefined).length
    Print(n)
  `,
  );
  const ms = performance.now() - t0;
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /\n12000$/);
  assert.equal(r.applied.length, 401);
  assert.ok(ms < 4000, `шло ${Math.round(ms)} мс`);
});
