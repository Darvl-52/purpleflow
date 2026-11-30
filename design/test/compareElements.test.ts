import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareElements, mockBoxes, type PageBox } from '../src/compareElements';
import { prepareDocument } from '../src/document';
import { layoutDocument } from '../src/layout';
import type { PenFile } from '../src/types';

const measurer = { width: (_f: string, _ls: number, s: string) => s.length * 8, metrics: () => ({ asc: 12, desc: 4 }) };

const doc = () => {
  const d = prepareDocument({
    children: [
      {
        id: 'page',
        type: 'frame',
        name: 'Page',
        x: 100,
        y: 50,
        width: 400,
        height: 300,
        layout: 'vertical',
        gap: 16,
        padding: [24, 32],
        fill: '#FFFFFF',
        children: [
          { id: 'title', type: 'text', name: 'Title', content: 'Hi', fontSize: 24, fontWeight: '700', fill: '#111111' },
          { id: 'buy', type: 'rectangle', name: 'Buy', width: 200, height: 48, cornerRadius: 8, fill: '#8A74EE' },
          { id: 'note', type: 'text', name: 'Note', content: 'x', fontSize: 14, fill: '#666666' },
        ],
      },
    ],
  } as unknown as PenFile);
  layoutDocument(d, { measurer });
  return d;
};

test('compareElements: по имени, от угла фрейма; конкретные расхождения, допуски, недостающие', () => {
  const frame = doc().children[0];
  const boxes = mockBoxes(frame);
  assert.deepEqual(
    boxes.map((b) => [b.name, b.x, b.y, b.w, b.h]),
    [
      ['Page', 0, 0, 400, 300],
      ['Title', 32, 24, 16, 28.799999999999997],
      ['Buy', 32, 68.8, 200, 48],
      ['Note', 32, 132.8, 8, 16.8],
    ],
  );
  // Страница сдвинута на 10, 20 (корень там) — сравнение от корня, сдвиг сам по себе не ошибка.
  const page: PageBox[] = [
    {
      name: 'Page',
      x: 10,
      y: 20,
      w: 400,
      h: 300,
      background: 'rgb(255, 255, 255)',
      padding: ['24px', '32px', '24px', '32px'],
      gap: '16px',
      radius: '0px',
    },
    { name: 'Title', x: 43, y: 44, w: 16, h: 29, color: 'rgb(17, 17, 17)', fontSize: '24px', fontWeight: '600' },
    { name: 'Buy', x: 42, y: 89, w: 180, h: 48, background: 'rgb(138, 117, 238)', radius: '12px' },
  ];
  const r = compareElements(boxes, page, 'Page');
  assert.deepEqual(r.origin, { x: 10, y: 20 });
  assert.equal(r.matched, 3);
  assert.deepEqual(r.diffs, [
    { name: 'Title', path: 'page/title', issues: ['начертание 600 вместо 700'] },
    { name: 'Buy', path: 'page/buy', issues: ['ширина 180 вместо 200', 'скругление 12 вместо 8'] },
  ]);
  assert.deepEqual(r.missing, [{ name: 'Note', path: 'page/note' }]);
});

test('compareElements: цвет вне допуска и прозрачный фон', () => {
  const boxes = mockBoxes(doc().children[0]);
  const r = compareElements(boxes, [
    { name: 'Page', x: 0, y: 0, w: 400, h: 300, background: 'rgba(0, 0, 0, 0)' },
    { name: 'Buy', x: 32, y: 69, w: 200, h: 48, background: 'rgb(255, 0, 0)', radius: '8px' },
  ]);
  assert.deepEqual(r.diffs.find((d) => d.name === 'Page')?.issues, ['фон прозрачный вместо #FFFFFF']);
  assert.deepEqual(r.diffs.find((d) => d.name === 'Buy')?.issues, ['фон #FF0000 вместо #8A74EE']);
});
