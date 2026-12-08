import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupComponents, matchesQuery, splitName } from './designComponents';

test('splitName: первый разделитель, без него — группы нет', () => {
  assert.deepEqual(splitName('Icon tool · Чат'), { group: 'Icon tool', short: 'Чат' });
  assert.deepEqual(splitName('Buttons/Primary/Large'), { group: 'Buttons', short: 'Primary/Large' });
  assert.deepEqual(splitName('Card — тёмная'), { group: 'Card', short: 'тёмная' });
  assert.deepEqual(splitName('Logo+lables'), { group: null, short: 'Logo+lables' });
  assert.deepEqual(splitName('/hidden'), { group: null, short: '/hidden' });
  assert.deepEqual(splitName('Tail · '), { group: null, short: 'Tail · ' });
});

test('groupComponents: группа от двух, на месте первого; одиночка с префиксом — как есть', () => {
  const items = ['Icon Star', 'Icon tool · Чат', 'Logo mark', 'Icon tool · Изображения', 'Card · одна'].map((name) => ({ name }));
  const out = groupComponents(items);
  assert.deepEqual(
    out.map((e) => (e.kind === 'item' ? e.item.name : `[${e.name}: ${e.items.map((i) => i.short).join(', ')}]`)),
    ['Icon Star', '[Icon tool: Чат, Изображения]', 'Logo mark', 'Card · одна'],
  );
});

test('matchesQuery: регистр и ё не важны, пустой запрос — всё', () => {
  assert.equal(matchesQuery('Icon tool · Орфография', 'орф'), true);
  assert.equal(matchesQuery('Ёлка', 'елк'), true);
  assert.equal(matchesQuery('Logo', '  '), true);
  assert.equal(matchesQuery('Logo', 'icon'), false);
});
