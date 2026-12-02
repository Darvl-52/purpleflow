import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { writeSandboxPw } from './services/chatbrowser.js';

// Поддельный Playwright CLI: сессия «жива», пока есть файл alive; attach её поднимает, close — гасит.
const FAKE = `
const fs = require('fs');
const args = process.argv.slice(2).filter((a) => !a.startsWith('-s='));
const alive = 'alive';
fs.appendFileSync('calls', args.join(' ') + '\\n');
if (args[0] === 'attach') { fs.writeFileSync(alive, ''); process.exit(0); }
if (args[0] === 'close') { fs.rmSync(alive, { force: true }); console.log('closed'); process.exit(0); }
if (args[0] === 'fail') { console.error('Error: что-то другое'); process.exit(3); }
if (!fs.existsSync(alive)) { console.log("The browser 'pf-x' is not open, please run open first"); process.exit(1); }
console.log('ok ' + args.join(' ') + ' TMPDIR=' + process.env.TMPDIR + ' SOCK=' + (process.env.PWTEST_SOCKETS_DIR ?? ''));
`;

// pw — shell-скрипт, браузера агента на Windows нет (chatBrowserAvailable).
test(
  'pw чата: сессия Playwright умерла — скрипт сам подключается заново и повторяет команду',
  { skip: process.platform === 'win32' },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf pw-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const cli = path.join(dir, 'fake cli.js');
    fs.writeFileSync(cli, FAKE);
    writeSandboxPw(dir, {
      session: 'pf-x',
      node: process.execPath,
      cli,
      tmp: '/tmp/t',
      endpoint: 'ws://127.0.0.1:1/chat/x?key=k',
      socketsDir: '/tmp/s',
    });
    const pw = (...a: string[]) => {
      try {
        return { out: execFileSync(path.join(dir, 'pw'), a, { encoding: 'utf8', stdio: 'pipe' }), code: 0 };
      } catch (e) {
        const x = e as { stdout: string; status: number };
        return { out: x.stdout, code: x.status };
      }
    };
    const calls = () => fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n');

    // Сессии нет — подключение и повтор; вывод — только от повтора, окружение передано.
    assert.deepEqual(pw('tab-list'), { out: 'ok tab-list TMPDIR=/tmp/t/ SOCK=/tmp/s\n', code: 0 });
    assert.deepEqual(calls(), ['tab-list', 'attach --cdp=ws://127.0.0.1:1/chat/x?key=k', 'tab-list']);
    // Жива — один вызов, аргументы с пробелами целы.
    assert.equal(pw('fill', 'e4', 'привет мир').out, 'ok fill e4 привет мир TMPDIR=/tmp/t/ SOCK=/tmp/s\n');
    // close — как есть, без переподключения; следующая команда снова поднимает сессию.
    assert.equal(pw('close').out, 'closed\n');
    assert.equal(pw('goto', 'http://a').code, 0);
    assert.deepEqual(calls().slice(-4), ['close', 'goto http://a', 'attach --cdp=ws://127.0.0.1:1/chat/x?key=k', 'goto http://a']);
    // Другая ошибка — код и текст как есть, без attach.
    const n = calls().length;
    const r = pw('fail');
    assert.equal(r.code, 3);
    assert.match(r.out, /что-то другое/);
    assert.equal(calls().length, n + 1);
  },
);
