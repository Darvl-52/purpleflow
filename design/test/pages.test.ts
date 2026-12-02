import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareDocument } from '../src/document';
import { applyOps, penFormat, stringifyPen, type RawPen } from '../src/ops';
import { normalizePen, pagesOf, pageView, pageOfNode } from '../src/pages';
import { parsePen } from '../src/index';
import type { PenFile } from '../src/types';

// Одна и та же выборка фреймов: 2.25 (фреймы в корне) и 2.26 (те же фреймы внутри страницы).
const frames = () => [
  {
    type: 'frame',
    id: 'btn',
    name: 'Button',
    reusable: true,
    x: 0,
    y: 0,
    width: 120,
    height: 40,
    fill: '$accent',
    children: [{ type: 'text', id: 'label', content: 'OK' }],
  },
  {
    type: 'frame',
    id: 'screen',
    x: 200,
    y: 0,
    width: 390,
    height: 844,
    children: [{ type: 'ref', id: 'b1', ref: 'btn', x: 10, y: 10, descendants: { label: { content: 'Отправить' } } }],
  },
];
const v25 = () => ({ version: '2.25', children: frames(), variables: { accent: { type: 'color', value: '#6c38cc' } }, fileToken: 't' });
const v26 = () => ({
  version: '2.26',
  children: [{ type: 'page', id: 'page', name: 'Page 1', children: frames() }],
  variables: { accent: { type: 'color', value: '#6c38cc' } },
  fileToken: 't',
});

/** Документ без вычисленного — для сравнения. */
const shape = (d: { children: unknown[] }) => JSON.stringify(d.children);

test('страницы: 2.25 и 2.26 с той же выборкой дают одинаковый документ', () => {
  const a = prepareDocument(v25() as PenFile);
  const b = prepareDocument(v26() as PenFile);
  assert.equal(shape(b), shape(a));
  assert.deepEqual(b.stats, a.stats);
  assert.deepEqual(
    b.children.map((n) => n.id),
    ['btn', 'screen'],
  );
  // Страница — не узел холста: у фреймов нет родителя-страницы, экземпляр раскрыт.
  assert.equal(b.children[1].$.parent, null);
  assert.equal(a.pages, undefined);
  assert.deepEqual(b.pages, [{ id: 'page', name: 'Page 1', frames: ['btn', 'screen'] }]);
  // Тот же результат через разбор текста, и исходник prepareDocument не меняет.
  const raw = v26();
  prepareDocument(raw as PenFile);
  assert.equal(raw.children[0].type, 'page');
  assert.equal(shape(parsePen(JSON.stringify(v26()))), shape(a));
});

test('страницы: формат определяется по узлам page, а не по version', () => {
  const future = { ...v26(), version: '9.0' };
  assert.equal(shape(prepareDocument(future as PenFile)), shape(prepareDocument(v25() as PenFile)));
  const old = { ...v25(), version: '2.26' };
  assert.equal(normalizePen(old).$pages, undefined);
});

test('страницы: запись — в том же формате, в каком прочли', () => {
  for (const make of [v25, v26]) {
    const text = JSON.stringify(make(), null, 2) + '\n';
    const raw = normalizePen(JSON.parse(text) as RawPen);
    assert.equal(stringifyPen(raw, penFormat(text)), text);
    // Правка не меняет формат: 2.25 остаётся без страниц, 2.26 — со страницей.
    applyOps(raw, [{ op: 'set', path: 'label', props: { content: 'Да' } }]);
    const out = JSON.parse(stringifyPen(raw, penFormat(text)));
    assert.equal(out.version, make().version);
    assert.equal(out.children[0].type, make === v26 ? 'page' : 'frame');
    assert.ok(!('$pages' in out));
  }
});

test('страницы: две страницы — узлы второй находятся по id, новый фрейм — на странице соседа', () => {
  const two = {
    version: '2.26',
    children: [
      { type: 'page', id: 'p1', name: 'Мобилка', children: frames() },
      {
        type: 'page',
        id: 'p2',
        name: 'Десктоп',
        children: [{ type: 'frame', id: 'desk', x: 0, y: 0, width: 1440, height: 900, children: [{ type: 'ref', id: 'b2', ref: 'btn' }] }],
      },
    ],
  };
  const text = JSON.stringify(two);
  const raw = normalizePen(JSON.parse(text) as RawPen);
  assert.deepEqual(
    pagesOf(raw).map((p) => [p.name, p.frames]),
    [
      ['Мобилка', ['btn', 'screen']],
      ['Десктоп', ['desk']],
    ],
  );
  const doc = prepareDocument(raw as unknown as PenFile);
  // Экземпляр на второй странице ссылается на компонент первой — раскрыт.
  const desk = doc.children.find((n) => n.id === 'desk')!;
  assert.equal(desk.children?.[0].$.component, 'btn');
  assert.equal(pageOfNode(doc, desk.children![0]), 'p2');
  assert.deepEqual(
    pageView(doc, 'p2').children.map((n) => n.id),
    ['desk'],
  );
  assert.deepEqual(
    pageView(doc, 'p1').children.map((n) => n.id),
    ['btn', 'screen'],
  );
  // Правка узла второй страницы по id и новый фрейм после «desk» — в файле на второй странице.
  applyOps(raw, [
    { op: 'set', path: 'desk', props: { name: 'Десктоп 1440' } },
    { op: 'insert', parent: null, node: { type: 'frame', id: 'desk2', width: 1280, height: 800 } },
  ]);
  const out = JSON.parse(stringifyPen(raw, penFormat(text)));
  assert.deepEqual(
    out.children.map((p: { id: string; children: { id: string }[] }) => [p.id, p.children.map((c) => c.id)]),
    [
      ['p1', ['btn', 'screen']],
      ['p2', ['desk', 'desk2']],
    ],
  );
  assert.equal(out.children[1].children[0].name, 'Десктоп 1440');
});
