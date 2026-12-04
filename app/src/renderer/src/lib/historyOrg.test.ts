import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addFolder,
  arrange,
  EMPTY_ORG,
  forget,
  historyKey,
  moveTo,
  removeFolder,
  renameFolder,
  setPinned,
  toggleFolder,
} from './historyOrg';

const it = (key: string) => ({ key });

test('папки: создать, переименовать, свернуть, удалить — записи возвращаются в историю', () => {
  const first = addFolder(EMPTY_ORG, '  Работа ', 'f1');
  const id = first.id;
  let { org } = addFolder(first.org, '', 'f2');
  assert.deepEqual(
    org.folders.map((f) => f.name),
    ['Новая папка', 'Работа'],
  );
  org = renameFolder(org, id, '  Клиенты ');
  org = renameFolder(org, id, '   ');
  assert.equal(org.folders.find((f) => f.id === id)?.name, 'Клиенты');
  org = toggleFolder(org, id);
  assert.equal(org.folders.find((f) => f.id === id)?.collapsed, true);
  org = toggleFolder(org, id);
  assert.equal('collapsed' in org.folders.find((f) => f.id === id)!, false);
  org = moveTo(org, 'chat:a', id);
  org = moveTo(org, 'chat:b', 'nope');
  assert.deepEqual(org.placed, { 'chat:a': 'f1' });
  org = removeFolder(org, id);
  assert.deepEqual(org.placed, {});
  assert.deepEqual(
    org.folders.map((f) => f.id),
    ['f2'],
  );
});

test('закрепление: сверху последнее закреплённое, повтор не дублирует, forget убирает отовсюду', () => {
  let org = setPinned(EMPTY_ORG, 'chat:a', true);
  org = setPinned(org, 'run:b', true);
  org = setPinned(org, 'chat:a', true);
  assert.deepEqual(org.pinned, ['chat:a', 'run:b']);
  org = setPinned(org, 'run:b', false);
  assert.deepEqual(org.pinned, ['chat:a']);
  org = moveTo(addFolder(org, 'x', 'f').org, 'chat:a', 'f');
  org = forget(org, 'chat:a');
  assert.deepEqual([org.pinned, org.placed], [[], {}]);
  assert.equal(forget(org, 'chat:zzz'), org);
  assert.equal(historyKey('run', '7'), 'run:7');
});

test('arrange: закреплённые, папки по порядку, остальное; порядок записей сохраняется', () => {
  let { org } = addFolder(EMPTY_ORG, 'Б', 'fb');
  ({ org } = addFolder(org, 'А', 'fa'));
  ({ org } = addFolder(org, 'Пустая', 'fe'));
  org = moveTo(org, 'chat:2', 'fa');
  org = moveTo(org, 'chat:4', 'fa');
  org = moveTo(org, 'run:3', 'fb');
  org = moveTo(org, 'chat:5', 'fb');
  org = setPinned(org, 'chat:5', true);
  const items = ['chat:1', 'chat:2', 'run:3', 'chat:4', 'chat:5', 'chat:6'].map(it);
  const a = arrange(items, org, true);
  assert.deepEqual(
    a.pinned.map((x) => x.key),
    ['chat:5'],
  );
  assert.deepEqual(
    a.folders.map((f) => [f.folder.name, f.items.map((x) => x.key)]),
    [
      ['Пустая', []],
      ['А', ['chat:2', 'chat:4']],
      ['Б', ['run:3']],
    ],
  );
  assert.deepEqual(
    a.rest.map((x) => x.key),
    ['chat:1', 'chat:6'],
  );
  // При поиске пустые папки не показываются; открепили — запись снова в своей папке.
  const b = arrange(items, setPinned(org, 'chat:5', false), false);
  assert.deepEqual(
    b.folders.map((f) => [f.folder.name, f.items.map((x) => x.key)]),
    [
      ['А', ['chat:2', 'chat:4']],
      ['Б', ['run:3', 'chat:5']],
    ],
  );
});
