import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { RunStore, writeAtomic } from './store.js';

test('запись не удалась (диск заполнен и т. п.): лог агента не роняет ядро, tmp не остаётся', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-store-'));
  try {
    const store = new RunStore(dir);
    // Вместо файла лога — папка: appendFileSync падает так же, как при ENOSPC.
    fs.mkdirSync(store.logFile('r1'));
    assert.doesNotThrow(() => store.appendLog('r1', 'вывод агента\n'));

    const target = path.join(dir, 'busy');
    fs.mkdirSync(path.join(target, 'inner'), { recursive: true });
    assert.throws(() => writeAtomic(target, '{}'));
    assert.deepEqual(
      fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
      [],
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
