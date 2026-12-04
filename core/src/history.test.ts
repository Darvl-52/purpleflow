import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { RunStore } from './store.js';
import { normalizeHistoryOrg } from './types.js';

test('normalizeHistoryOrg: мусор отбрасывается, ссылки только на свои папки', () => {
  assert.deepEqual(normalizeHistoryOrg(null), { folders: [], pinned: [], placed: {} });
  assert.deepEqual(normalizeHistoryOrg('x'), { folders: [], pinned: [], placed: {} });
  const org = normalizeHistoryOrg({
    folders: [
      { id: 'f1', name: '  Работа  ', collapsed: true },
      { id: 'f1', name: 'дубль' },
      { id: 'f2', name: '   ' },
      { id: '../evil', name: 'x' },
      { id: 'f3', name: 'я'.repeat(100), collapsed: 'yes' },
      7,
    ],
    pinned: ['chat:a', 'chat:a', 'run:b', 'file:/etc/passwd', 3],
    placed: { 'chat:a': 'f1', 'run:b': 'f9', 'chat:c': 'f2', bad: 'f1' },
  });
  assert.deepEqual(
    org.folders.map((f) => [f.id, f.name.length > 20 ? f.name.length : f.name, f.collapsed]),
    [
      ['f1', 'Работа', true],
      ['f2', 'Папка', undefined],
      ['f3', 60, undefined],
    ],
  );
  assert.deepEqual(org.pinned, ['chat:a', 'run:b']);
  assert.deepEqual(org.placed, { 'chat:a': 'f1', 'chat:c': 'f2' });
});

test('RunStore: папки истории переживают перезапуск, испорченный файл — пусто', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-org-'));
  try {
    const store = new RunStore(dir);
    assert.deepEqual(store.readHistoryOrg(), { folders: [], pinned: [], placed: {} });
    const saved = store.writeHistoryOrg({
      folders: [{ id: 'f1', name: 'Важное' }],
      pinned: ['chat:x'],
      placed: { 'chat:y': 'f1', 'chat:z': 'nope' },
    });
    assert.deepEqual(saved.placed, { 'chat:y': 'f1' });
    assert.deepEqual(new RunStore(dir).readHistoryOrg(), saved);
    fs.writeFileSync(path.join(dir, 'history-folders.json'), '{oops');
    assert.deepEqual(new RunStore(dir).readHistoryOrg(), { folders: [], pinned: [], placed: {} });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
