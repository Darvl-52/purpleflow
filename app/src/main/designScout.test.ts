import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCOUT_LIMIT, ScoutWatch } from './designScout';

test('ScoutWatch: напоминание на 15-м чтении без правок, потом каждые 5; правка обнуляет, ход — свой счёт', () => {
  const w = new ScoutWatch();
  const read = (turn = 't1', tool = 'design_node') => w.note(turn, tool, false);
  for (let i = 1; i < SCOUT_LIMIT; i++) assert.equal(read(), null);
  assert.match(read()!, /15-й вызов разведки/);
  for (let i = 0; i < 4; i++) assert.equal(read(), null);
  assert.match(read()!, /20-й/);
  // Другой ход считается отдельно; код и повторы — не разведка.
  assert.equal(read('t2'), null);
  assert.equal(w.note('t1', 'design_code', false), null);
  assert.equal(w.note('t1', 'design_repeats', false), null);
  // Правка — счёт заново.
  assert.equal(w.note('t1', 'design_set', true), null);
  for (let i = 1; i < SCOUT_LIMIT; i++) assert.equal(read(), null);
  assert.ok(read());
});
