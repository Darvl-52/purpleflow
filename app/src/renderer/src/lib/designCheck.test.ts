import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PenNode } from '@purpleflow/design';
import { layoutReport } from './designCheck';

const node = (o: Partial<PenNode> & { type: string; id: string }, $: Partial<PenNode['$']>, children: PenNode[] = []): PenNode => {
  const n = { ...o, children, $: { parent: null, x: 0, y: 0, w: 0, h: 0, ...$ } } as unknown as PenNode;
  for (const c of children) c.$.parent = n;
  return n;
};

test('layoutReport: обрезанное, вылезшее, схлопнувшееся и не влезший текст; размеры детей', () => {
  const root = node({ type: 'frame', id: 'scr', name: 'Экран', clip: true, layout: 'vertical' }, { w: 375, h: 800 }, [
    node({ type: 'frame', id: 'hdr', name: 'Шапка' }, { x: 0, y: 0, w: 375, h: 60 }),
    node({ type: 'frame', id: 'gone', name: 'Низ' }, { x: 0, y: 900, w: 375, h: 60 }),
    node({ type: 'frame', id: 'row', name: 'Ряд', layout: 'horizontal' }, { x: 0, y: 60, w: 375, h: 40 }, [
      node({ type: 'frame', id: 'wide' }, { x: 0, y: 0, w: 420, h: 40 }),
      node({ type: 'frame', id: 'flat' }, { x: 0, y: 0, w: 0, h: 40 }, [node({ type: 'text', id: 'in', content: 'x' }, { w: 5, h: 5 })]),
    ]),
    node(
      { type: 'text', id: 'txt', content: 'Длинный текст', textGrowth: 'fixed-width-height' },
      { x: 0, y: 100, w: 100, h: 20, lines: ['a', 'b', 'c'], lh: 20, lineW: [90, 90, 90] },
    ),
  ]);
  const out = layoutReport(root);
  assert.match(out, /^scr «Экран» 375×800 — проблем: 4/);
  assert.match(out, /Дети: hdr «Шапка» 0,0 375×60; gone «Низ» 0,900 375×60/);
  assert.match(out, /gone «Низ» 0,900 375×60: целиком обрезан родителем «Экран»/);
  assert.match(out, /wide 0,0 420×40: вылезает за родителя «Ряд»/);
  assert.match(out, /flat 0,0 0×40: нулевой размер/);
  assert.match(out, /txt 0,100 100×20: текст не влезает по высоте: 3 строк/);
  assert.match(layoutReport(node({ type: 'frame', id: 'ok' }, { w: 10, h: 10 })), /без проблем/);
});
