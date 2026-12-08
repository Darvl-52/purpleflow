import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, type RawNode, type RawPen } from '../src/ops';
import { detachOps, instancesOf, makeComponentOps, toLibraryOps, unmakeComponentOps } from '../src/components';
import { prepareDocument } from '../src/document';
import type { PenFile } from '../src/types';

const mock = (): RawPen => ({
  version: '2.25',
  imports: { ds: 'design-system.lib.pen' },
  variables: { brand: { type: 'color', value: '#8A74EE' }, gap: { type: 'number', value: 12 } },
  children: [
    {
      id: 'card',
      type: 'frame',
      name: 'Карточка',
      x: 40,
      y: 40,
      width: 'fill_container',
      height: 120,
      fill: '$brand',
      gap: '$gap',
      theme: { 'ds:mode': 'dark' },
      children: [
        { id: 'ttl', type: 'text', content: '$brand — не токен в тексте', fill: '$ds:ink' },
        { id: 'pic', type: 'rectangle', width: 40, height: 40, fill: { type: 'image', url: 'img/a.png', mode: 'fill' } },
        { id: 'ok', type: 'ref', ref: 'ds:btn' },
      ],
    },
    { id: 'use', type: 'ref', ref: 'ds:btn', x: 300, y: 0, descendants: { lbl: { content: 'Купить сейчас' } } },
  ],
});
const lib = (): RawPen => ({
  version: '2.25',
  variables: { ink: { type: 'color', value: '#111111' }, brand: { type: 'color', value: '#FF0000' } },
  children: [
    {
      id: 'btn',
      type: 'frame',
      name: 'Кнопка',
      reusable: true,
      x: 0,
      y: 0,
      width: 160,
      height: 48,
      fill: '$ink',
      children: [{ id: 'lbl', type: 'text', content: 'Купить' }],
    },
  ],
});
const byId = (list: RawNode[], id: string): RawNode | undefined => {
  for (const n of list) {
    if (n.id === id) return n;
    const hit = n.children && byId(n.children, id);
    if (hit) return hit;
  }
};

test('компонент: сделать и снять; снять с экземплярами нельзя', () => {
  const raw: RawPen = {
    children: [
      { id: 'a', type: 'frame', width: 10, height: 10 },
      { id: 'b', type: 'ref', ref: 'a' },
    ],
  };
  applyOps(raw, makeComponentOps(raw, 'a'));
  assert.equal(raw.children[0].reusable, true);
  assert.deepEqual(instancesOf(raw, 'a'), ['b']);
  assert.throws(() => unmakeComponentOps(raw, 'a'), /экземпл/);
  assert.throws(() => makeComponentOps(raw, 'b'), /экземпляр/);
  applyOps(raw, [{ op: 'remove', path: 'b' }]);
  applyOps(raw, unmakeComponentOps(raw, 'a'));
  assert.equal('reusable' in raw.children[0], false);
});

test('отвязать экземпляр системы: копия с переопределениями, токены и вложенные — с псевдонимом, свои id', () => {
  const raw = mock();
  const before = structuredClone(raw);
  const { inverse } = applyOps(raw, detachOps(raw, 'use', { ds: lib() }));
  const copy = raw.children[1];
  assert.equal(copy.id, 'use');
  assert.equal(copy.type, 'frame');
  assert.equal(copy.x, 300);
  assert.equal(copy.fill, '$ds:ink');
  assert.equal('reusable' in copy, false);
  assert.equal(copy.children![0].content, 'Купить сейчас');
  assert.notEqual(copy.children![0].id, 'lbl');
  // Рисуется так же, как экземпляр.
  const doc = prepareDocument(raw as unknown as PenFile, undefined, { ds: lib() as unknown as PenFile });
  assert.equal(doc.children[1].children?.[0].content, 'Купить сейчас');
  applyOps(raw, inverse);
  assert.deepEqual(raw, before);
});

test('отвязать свой экземпляр: путь через вложенный экземпляр уходит в его переопределения', () => {
  const raw: RawPen = {
    children: [
      { id: 'icon', type: 'frame', reusable: true, children: [{ id: 'g', type: 'rectangle', fill: '#000' }] },
      { id: 'row', type: 'frame', reusable: true, children: [{ id: 'i', type: 'ref', ref: 'icon' }] },
      { id: 'r1', type: 'ref', ref: 'row', descendants: { 'i/g': { fill: '#f00' } } },
    ],
  };
  applyOps(raw, detachOps(raw, 'r1'));
  const nested = raw.children[2].children![0];
  assert.equal(nested.type, 'ref');
  assert.deepEqual(nested.descendants, { g: { fill: '#f00' } });
  assert.throws(() => detachOps(raw, 'row'), /только экземпляр/);
});

test('в систему: компонент в библиотеке, в макете экземпляр; токены едут вместе, ссылки становятся своими', () => {
  const raw = mock();
  const l = lib();
  const r = toLibraryOps(raw, l, 'card', 'ds', { size: { w: 320, h: 120 }, rebase: (u) => `../screens/${u}` });
  applyOps(l, r.libOps);
  applyOps(raw, r.mockOps);
  const comp = l.children[1];
  assert.equal(r.ref, `ds:${comp.id}`);
  assert.equal(comp.reusable, true);
  assert.equal(comp.width, 320);
  assert.equal(comp.x, 240);
  // brand в системе уже есть с другим значением — едет под новым именем; gap — как есть.
  assert.equal(comp.fill, '$brand-2');
  assert.equal(comp.gap, '$gap');
  assert.deepEqual(l.variables!['brand-2'], { type: 'color', value: '#8A74EE' });
  assert.deepEqual(l.variables!.gap, { type: 'number', value: 12 });
  assert.deepEqual(comp.theme, { mode: 'dark' });
  const [ttl, pic, ok] = comp.children!;
  assert.equal(ttl.fill, '$ink');
  assert.equal(ttl.content, '$brand — не токен в тексте');
  assert.equal((pic.fill as { url: string }).url, '../screens/img/a.png');
  assert.equal(ok.ref, 'btn');
  const inst = raw.children[0];
  assert.deepEqual(inst, { type: 'ref', id: 'card', ref: r.ref, width: 'fill_container', x: 40, y: 40 });
  // Макет рисует экземпляр из системы.
  const doc = prepareDocument(raw as unknown as PenFile, undefined, { ds: l as unknown as PenFile });
  assert.equal(doc.children[0].children?.length, 3);
});

test('в систему: компонент макета — его экземпляры переходят на систему; блок со своими вложенными компонентами — после них', () => {
  const raw: RawPen = {
    children: [
      { id: 'tag', type: 'frame', reusable: true, x: 0, y: 0, width: 60, height: 20 },
      { id: 't1', type: 'ref', ref: 'tag', x: 100, y: 0 },
      { id: 'box', type: 'frame', children: [{ id: 't2', type: 'ref', ref: 'tag' }] },
    ],
  };
  const l: RawPen = { children: [] };
  assert.throws(() => toLibraryOps(raw, l, 'box', 'ds'), /сначала перенесите/);
  const r = toLibraryOps(raw, l, 'tag', 'ds');
  applyOps(l, r.libOps);
  applyOps(raw, r.mockOps);
  assert.equal(byId(raw.children, 't1')!.ref, r.ref);
  assert.equal(byId(raw.children, 't2')!.ref, r.ref);
  assert.equal(raw.children[0].ref, r.ref);
  assert.throws(() => toLibraryOps(raw, l, 't1', 'ds'), /экземпляр/);
  // После переноса вложенный экземпляр уже из системы — блок переносится.
  assert.doesNotThrow(() => toLibraryOps(raw, l, 'box', 'ds'));
});
