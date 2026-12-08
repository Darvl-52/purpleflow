// Скачивание большого файла, которое переживает обрыв связи посреди передачи. Соединение с CDN GitHub на части
// сетей рвётся через десятки мегабайт (net::ERR_HTTP2_PROTOCOL_ERROR и подобное): тогда просим остаток файла
// заголовком Range с уже скачанного места, переключаясь между сетевыми стеками, и досчитываем сумму на лету.
import { createHash } from 'node:crypto';
import fs from 'node:fs';

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
export interface Stack {
  name: string;
  fetch: Fetcher;
}

export interface DownloadOptions {
  /** Сетевые стеки по очереди: каждая следующая попытка идёт через следующий. */
  stacks: Stack[];
  /** Ожидаемый размер в байтах: по нему понятно, что файл докачан, и считается прогресс. */
  size: number;
  algorithm: 'sha256' | 'sha512';
  timeoutMs: number;
  /** «PurpleFlow» — для текста ошибки. */
  what: string;
  onProgress?: (p: number) => void;
  /** Сколько попыток подряд без единого нового байта, прежде чем сдаться. Попытка с продвижением счёт обнуляет. */
  maxIdleAttempts?: number;
  /** Пауза перед повтором; растёт с числом попыток без продвижения. */
  retryDelayMs?: (idle: number) => number;
}

/** «HTTP 400 от release-assets.githubusercontent.com (AuthenticationFailed)» — чтобы по отчёту было видно, кто отказал. */
export async function describeFailure(res: Response): Promise<string> {
  let host = '';
  try {
    host = new URL(res.url).host;
  } catch {
    /* адреса нет — опишем без него */
  }
  let body = '';
  try {
    body = (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 200);
  } catch {
    /* тело не прочиталось */
  }
  const code = /<Code>([^<]+)<\/Code>/.exec(body)?.[1];
  return `HTTP ${res.status}${host ? ` от ${host}` : ''}${code ? ` (${code})` : body ? `: ${body}` : ''}`;
}

const mb = (n: number) => `${Math.round(n / 1e6)} МБ`;

/** Скачать url в dest и вернуть сумму файла (sha512 — base64, sha256 — hex, как их публикуют). */
export async function downloadResumable(url: string, dest: string, o: DownloadOptions): Promise<string> {
  const maxIdle = o.maxIdleAttempts ?? 6;
  const delay = o.retryDelayMs ?? ((idle) => Math.min(2000 * idle, 10_000));
  const deadline = Date.now() + o.timeoutMs;
  const failures: string[] = [];
  let hash = createHash(o.algorithm);
  let got = 0;
  let last = 0;
  let idle = 0;
  const fh = await fs.promises.open(dest, 'w');
  try {
    for (let attempt = 0; got < o.size || o.size === 0; attempt++) {
      if (idle >= maxIdle || Date.now() >= deadline) break;
      if (attempt > 0) await new Promise((r) => setTimeout(r, delay(idle)));
      const stack = o.stacks[attempt % o.stacks.length];
      const before = got;
      try {
        const res = await stack.fetch(url, {
          headers: got > 0 ? { Range: `bytes=${got}-` } : {},
          signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
        });
        if (!res.ok || !res.body) {
          failures.push(`${stack.name}: ${await describeFailure(res)}`);
          idle++;
          continue;
        }
        // Сервер прислал не остаток, а файл целиком (или не с того места) — начинаем заново, иначе сумма не сойдётся.
        if (got > 0 && !(res.status === 206 && res.headers.get('content-range')?.startsWith(`bytes ${got}-`))) {
          got = 0;
          last = 0;
          hash = createHash(o.algorithm);
          await fh.truncate(0);
        }
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          await fh.write(value, 0, value.length, got);
          hash.update(value);
          got += value.length;
          if (o.size && got - last > o.size / 200) {
            last = got;
            o.onProgress?.(Math.min(1, got / o.size));
          }
        }
        // Размер заранее не известен — дочитали поток до конца, значит, файл целиком.
        if (o.size === 0) return hash.digest(o.algorithm === 'sha512' ? 'base64' : 'hex');
        if (got < o.size) failures.push(`${stack.name}: соединение закрылось на ${mb(got)} из ${mb(o.size)}`);
      } catch (e) {
        failures.push(`${stack.name}: ${(e as Error).message}`);
      }
      idle = got > before ? 0 : idle + 1;
    }
  } finally {
    await fh.close();
  }
  if (o.size && got === o.size) return hash.digest(o.algorithm === 'sha512' ? 'base64' : 'hex');
  const where = got > 0 ? ` (скачано ${mb(got)} из ${mb(o.size)})` : '';
  const why = got > o.size ? 'файл оказался больше ожидаемого' : [...new Set(failures)].join('; ');
  throw new Error(`Не удалось скачать ${o.what}${where}. ${why}`);
}
