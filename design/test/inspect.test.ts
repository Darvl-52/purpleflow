import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, type RawNode, type RawPen } from '../src/ops';
import { cloneOps, styleDigest } from '../src/inspect';

const screen = (): RawNode => ({
  id: 'scr',
  type: 'frame',
  name: 'Экран',
  x: 0,
  y: 0,
  width: 375,
  height: 812,
  layout: 'vertical',
  padding: 16,
  gap: 12,
  fill: '$bg',
  children: [
    { id: 'ttl', type: 'text', content: 'Изображения', fontFamily: 'Inter', fontSize: 22, fontWeight: '600', fill: '$ink' },
    { id: 'sub', type: 'text', content: 'Опишите картинку', fontFamily: 'Inter', fontSize: 15, fontWeight: '400', fill: '$ink-2' },
    {
      id: 'card',
      type: 'frame',
      fill: '$surface',
      cornerRadius: 16,
      padding: [12, 16],
      gap: 8,
      stroke: { fill: '$line', thickness: 1 },
      effect: { type: 'shadow', color: '#0000001a', blur: 12 },
      children: [
        { id: 'cap', type: 'text', content: 'Галерея', fontFamily: 'Inter', fontSize: 15, fontWeight: '400', fill: '$ink' },
        { id: 'ico', type: 'icon', library: 'lucide', icon: 'image', width: 18, height: 18, fill: '$ink-2' },
      ],
    },
    { id: 'btn', type: 'ref', ref: 'ds:btn' },
    { id: 'off', type: 'text', content: 'скрытый', fontSize: 99, enabled: false },
  ],
});

test('сводка стиля: стили текста с примером, цвета, скругления, отступы, тени, компоненты с именем, иконки', () => {
  const s = styleDigest(screen(), (r) => (r === 'ds:btn' ? 'Кнопка' : undefined));
  assert.match(s, /^frame scr «Экран» 375×812, vertical, отступы 16, шаг 12, фон \$bg — узлов 8/);
  assert.match(s, /Inter 15 400 ×2 — «Опишите картинку»/);
  assert.match(s, /Inter 22 600 ×1 — «Изображения»/);
  assert.match(s, /Цвет текста: \$ink ×2, \$ink-2/);
  assert.match(s, /Заливки: \$surface, \$ink-2/);
  assert.match(s, /Обводки: \$line 1px/);
  assert.match(s, /Скругления: 16/);
  assert.match(s, /Отступы: 16, \[12,16\]/);
  assert.match(s, /Шаги: 12, 8/);
  assert.match(s, /Тени: \{"type":"shadow"/);
  assert.match(s, /Компоненты: Кнопка \(ds:btn\)/);
  assert.match(s, /Иконки: lucide 18/);
  assert.doesNotMatch(s, /99/, 'скрытое не считается');
});

test('копия экрана: правее образца, новые id, правки по id образца и замена текстов; отмена одной операцией', () => {
  const raw: RawPen = { children: [screen(), { id: 'cmp', type: 'frame', reusable: true, x: 0, y: 900, width: 10, height: 10 }] };
  const before = structuredClone(raw);
  const r = cloneOps(raw, 'scr', { changes: { scr: { name: 'Экран 3D' }, card: { cornerRadius: 20 } }, texts: { Изображения: '3D' } });
  const { inverse } = applyOps(raw, r.ops);
  const copy = raw.children[1];
  assert.equal(copy.id, r.root);
  assert.equal(copy.name, 'Экран 3D');
  assert.equal(copy.x, 475);
  assert.equal(copy.y, 0);
  assert.equal(copy.children![0].content, '3D');
  assert.equal(copy.children![2].cornerRadius, 20);
  assert.equal(copy.children![3].ref, 'ds:btn', 'экземпляр остаётся экземпляром');
  assert.equal(r.ids.get('card'), copy.children![2].id);
  const all = (l: RawNode[]): string[] => l.flatMap((n) => [n.id!, ...(n.children ? all(n.children) : [])]);
  const list = all(raw.children);
  assert.equal(new Set(list).size, list.length, 'id не повторяются');
  // Образец не тронут.
  assert.equal(raw.children[0].children![0].content, 'Изображения');
  applyOps(raw, inverse);
  assert.deepEqual(raw, before);
});

test('копия блока — следом за образцом в том же родителе; компонент копируется обычным узлом; ошибки', () => {
  const raw: RawPen = { children: [screen(), { id: 'cmp', type: 'frame', reusable: true, x: 0, y: 900, width: 10, height: 10 }] };
  applyOps(raw, cloneOps(raw, 'card').ops);
  assert.equal(raw.children[0].children![3].type, 'frame');
  assert.notEqual(raw.children[0].children![3].id, 'card');
  const c = cloneOps(raw, 'cmp', { x: 50, y: 60 });
  applyOps(raw, c.ops);
  const copy = raw.children.find((n) => n.id === c.root)!;
  assert.equal('reusable' in copy, false);
  assert.deepEqual([copy.x, copy.y], [50, 60]);
  assert.throws(() => cloneOps(raw, 'nope'), /Нет узла/);
  assert.throws(() => cloneOps(raw, 'btn/lbl'), /внутри экземпляра/);
  assert.throws(() => cloneOps(raw, 'card', { changes: { zzz: { fill: '#000' } } }), /нет узлов: zzz/);
});
