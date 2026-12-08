import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RawPen } from '@purpleflow/design';
import { thumbSource } from './designThumb';

test('thumbSource: компонент и только нужные ему компоненты, по цепочке; экраны макета — мимо', () => {
  const src: RawPen = {
    version: '2.25',
    variables: { ink: { type: 'color', value: '#111' } },
    children: [
      {
        type: 'frame',
        id: 'screen',
        children: [
          {
            type: 'frame',
            id: 'btn',
            reusable: true,
            x: 40,
            y: 50,
            layoutPosition: 'absolute',
            children: [
              { type: 'ref', id: 'i1', ref: 'icon' },
              { type: 'ref', id: 'd1', ref: 'ds:x' },
            ],
          },
        ],
      },
      { type: 'frame', id: 'icon', reusable: true, children: [{ type: 'ref', id: 'g1', ref: 'glyph' }] },
      { type: 'frame', id: 'glyph', reusable: true },
      { type: 'frame', id: 'other', reusable: true },
      { type: 'frame', id: 'big', children: Array.from({ length: 50 }, (_, i) => ({ type: 'text', id: `t${i}`, content: 'x' })) },
    ],
  } as RawPen;
  const out = thumbSource(src, 'btn', { w: 120, h: 40 })!;
  assert.deepEqual(
    out.children.map((c) => c.id),
    ['icon', 'glyph', 'btn'],
  );
  const btn = out.children[2];
  assert.deepEqual([btn.x, btn.y, btn.width, btn.height, btn.layoutPosition], [0, 0, 120, 40, undefined]);
  assert.ok(out.children.slice(0, 2).every((c) => (c.y as number) <= -100_000));
  assert.deepEqual(out.variables, src.variables);
  // Исходник не тронут.
  assert.equal((src.children[0].children![0] as { x: number }).x, 40);
  assert.equal(thumbSource(src, 'nope', { w: 1, h: 1 }), null);
});
