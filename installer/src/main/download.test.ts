import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { downloadResumable, type Stack } from './download';

const FILE = randomBytes(1_000_000);
const SHA512 = createHash('sha512').update(FILE).digest('base64');
const node: Stack[] = [
  { name: 'A', fetch: (u, i) => fetch(u, i) },
  { name: 'B', fetch: (u, i) => fetch(u, i) },
];

/** Сервер, который отдаёт FILE, но обрывает соединение после cut байт в первых breaks ответах. */
async function serve(o: { breaks: number; cut: number; ranges: boolean }) {
  const seen: (string | undefined)[] = [];
  let left = o.breaks;
  const server = http.createServer((req, res) => {
    seen.push(req.headers.range);
    const m = o.ranges ? /^bytes=(\d+)-$/.exec(req.headers.range ?? '') : null;
    const from = m ? Number(m[1]) : 0;
    const body = FILE.subarray(from);
    res.writeHead(m ? 206 : 200, {
      'content-length': body.length,
      ...(m ? { 'content-range': `bytes ${from}-${FILE.length - 1}/${FILE.length}` } : {}),
    });
    if (left-- > 0) {
      res.write(body.subarray(0, o.cut), () => setTimeout(() => res.socket?.destroy(), 20));
    } else res.end(body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/f`;
  return { url, seen, close: () => new Promise((r) => server.close(r)) };
}

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dl-')), 'f');
const opts = { stacks: node, size: FILE.length, algorithm: 'sha512' as const, timeoutMs: 30_000, what: 'файл', retryDelayMs: () => 0 };

test('после обрывов докачивает остаток с нужного места', async () => {
  const s = await serve({ breaks: 3, cut: 200_000, ranges: true });
  const dest = tmp();
  try {
    assert.equal(await downloadResumable(s.url, dest, opts), SHA512);
    assert.deepEqual(fs.readFileSync(dest), FILE);
    assert.deepEqual(s.seen, [undefined, 'bytes=200000-', 'bytes=400000-', 'bytes=600000-']);
  } finally {
    await s.close();
  }
});

test('сервер без Range — начинает файл заново и не портит сумму', async () => {
  const s = await serve({ breaks: 2, cut: 300_000, ranges: false });
  const dest = tmp();
  try {
    assert.equal(await downloadResumable(s.url, dest, opts), SHA512);
    assert.deepEqual(fs.readFileSync(dest), FILE);
  } finally {
    await s.close();
  }
});

test('без продвижения сдаётся и пишет, сколько успело скачаться', async () => {
  const s = await serve({ breaks: 100, cut: 0, ranges: true });
  try {
    await assert.rejects(downloadResumable(s.url, tmp(), { ...opts, maxIdleAttempts: 3 }), /Не удалось скачать файл\. A: .*B: /);
  } finally {
    await s.close();
  }
});

test('HTTP-ошибка описана с кодом', async () => {
  const server = http.createServer((_, res) => res.writeHead(404).end('nope'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/f`;
  try {
    await assert.rejects(downloadResumable(url, tmp(), { ...opts, maxIdleAttempts: 2 }), /HTTP 404 от 127\.0\.0\.1:\d+: nope/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
