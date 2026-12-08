import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, type RawNode, type RawPen } from '../src/ops';
import { findRepeats, replaceWithInstanceOps } from '../src/repeats';
import { prepareDocument } from '../src/document';
import type { PenFile } from '../src/types';

/** Док с кнопкой: рамка → кнопка → иконка и подпись. */
const dock = (id: string, label: string, color = '#1451CD'): RawNode => ({
  id,
  type: 'frame',
  name: 'Dock',
  layout: 'vertical',
  x: 0,
  y: 634,
  layoutPosition: 'absolute',
  width: 375,
  padding: 16,
  children: [
    {
      id: `${id}b`,
      type: 'frame',
      name: 'Button',
      fill: color,
      cornerRadius: 24,
      children: [
        { id: `${id}i`, type: 'icon', library: 'lucide', icon: 'sparkles', width: 18, height: 18, fill: '#FFFFFF' },
        { id: `${id}t`, type: 'text', content: label, fontSize: 16, fill: '#FFFFFF' },
      ],
    },
  ],
});
const screen = (id: string, d: RawNode): RawNode => ({
  id,
  type: 'frame',
  name: `Экран ${id}`,
  width: 375,
  height: 812,
  layout: 'vertical',
  children: [{ id: `${id}h`, type: 'text', content: 'Заголовок' }, d],
});

test('повторы: док в трёх экранах — одна группа с экранами; его кнопка отдельно не показывается; экраны и компоненты — нет', () => {
  const raw: RawPen = {
    children: [
      screen('s1', dock('d1', 'Сгенерировать')),
      screen('s2', dock('d2', 'Создать', '#54C89D')),
      screen('s3', dock('d3', 'Оживить')),
      { id: 'cmp', type: 'frame', reusable: true, children: [dock('d4', 'x')] },
    ],
  };
  const g = findRepeats(raw);
  assert.equal(g.length, 1);
  assert.equal(g[0].name, 'Dock');
  assert.equal(g[0].nodes, 4);
  assert.deepEqual(
    g[0].copies.map((c) => `${c.id}@${c.screen}`),
    ['d1@Экран s1', 'd2@Экран s2', 'd3@Экран s3'],
  );
  assert.equal(findRepeats(raw, { minCopies: 4 }).length, 0);
});

test('заменить копию экземпляром: место и id те же, отличия — переопределениями; рисуется так же; отмена', () => {
  const raw: RawPen = { children: [screen('s1', dock('d1', 'Сгенерировать')), screen('s2', dock('d2', 'Создать', '#54C89D'))] };
  applyOps(raw, [{ op: 'set', path: 'd1', props: { reusable: true } }]);
  const before = structuredClone(raw);
  const drawnBefore = JSON.stringify(
    (prepareDocument(structuredClone(raw) as unknown as PenFile).children[1].children![1].children![0].children ?? []).map((n) => [
      n.type,
      n.content,
      n.fill,
    ]),
  );
  const { inverse } = applyOps(raw, replaceWithInstanceOps(raw, 'd2', 'd1'));
  const inst = raw.children[1].children![1];
  assert.deepEqual(inst, {
    type: 'ref',
    id: 'd2',
    ref: 'd1',
    name: 'Dock',
    x: 0,
    y: 634,
    layoutPosition: 'absolute',
    descendants: { d1b: { fill: '#54C89D' }, 'd1b/d1t': { content: 'Создать' } },
  });
  const drawn = prepareDocument(structuredClone(raw) as unknown as PenFile).children[1].children![1];
  assert.equal(drawn.children![0].fill, '#54C89D');
  assert.equal(drawn.children![0].children![1].content, 'Создать');
  assert.notEqual(drawnBefore, '');
  applyOps(raw, inverse);
  assert.deepEqual(raw, before);
});

test('заменить: другое устройство, не компонент, сам компонент, узел внутри экземпляра — понятные ошибки', () => {
  const other = dock('d2', 'Создать');
  other.children![0].children!.pop();
  const raw: RawPen = { children: [screen('s1', dock('d1', 'Сгенерировать')), screen('s2', other), screen('s3', dock('d3', 'x'))] };
  assert.throws(() => replaceWithInstanceOps(raw, 'd3', 'd1'), /не компонент/);
  applyOps(raw, [{ op: 'set', path: 'd1', props: { reusable: true } }]);
  assert.throws(() => replaceWithInstanceOps(raw, 'd2', 'd1'), /устроен иначе/);
  assert.throws(() => replaceWithInstanceOps(raw, 'd1', 'd1'), /сам компонент/);
  assert.throws(() => replaceWithInstanceOps(raw, 'd1/d1b', 'd1'), /внутри экземпляра/);
  assert.doesNotThrow(() => replaceWithInstanceOps(raw, 'd3', 'd1'));
});
