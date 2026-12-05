// Референсы для generate_image: сервер PurpleSchool принимает только ссылки (или data:), а приложенные к чату фото лежат
// у агента на диске. Ядро загружает их по ключу аккаунта во временное хранилище генерации (у PurpleSchool не хранятся,
// удаляются через сутки) и даёт агенту ссылки — вписать сам мегабайты base64 он не может.
import fs from 'node:fs';
import path from 'node:path';
import { trace } from '../trace.js';
import type { ChatMessage } from '../types.js';

/** Форматы, которые принимает загрузка картинок PurpleSchool. */
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
/** Больше сервер генерации всё равно не возьмёт референсом. */
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
/** Ссылка хранилища живёт 24 часа — старше этого срока фото загружаем заново, с запасом на долгий ход агента. */
export const REF_TTL_MS = 20 * 60 * 60_000;

/** Вызов, который рисует картинку: claude и codex пишут его одинаково (см. MEDIA_CALL в chatparts). */
const MEDIA_CALL = /^purpleschool · (generate_image|get_image_task)\b/;

/** В чате уже рисовали: следующие фото, скорее всего, тоже для генерации («вот следующая вещь»), даже без слова «нарисуй». */
export function chatDrewImages(messages: ChatMessage[]): boolean {
  return messages.some((m) => m.role === 'assistant' && (m.parts ?? []).some((p) => p.kind === 'tool' && MEDIA_CALL.test(p.text)));
}

/** Человек сам просит пустить фото в генерацию: имя инструмента или слово «референс». */
export const mentionsReference = (text: string) => /generate_image|reference_images|референс|reference image/i.test(text);

export interface RefUpload {
  file: string;
  url?: string;
  error?: string;
}

/** Загруженное фото чата: ссылка и когда она получена. */
export interface RefCacheEntry {
  url: string;
  at: string;
}

/**
 * Загружает картинки и возвращает ссылки; загруженные в этом чате недавно (cache: путь → ссылка) не грузит повторно.
 * По одной: у загрузки лимит запросов, параллельные упрутся в него быстрее.
 */
export async function uploadRefs(
  files: string[],
  upload: { url: string; key: string },
  cache: Record<string, RefCacheEntry>,
  now = Date.now(),
): Promise<RefUpload[]> {
  const out: RefUpload[] = [];
  for (const file of files) {
    const hit = cache[file];
    // Запись старого вида (строка) или ссылка старше срока — грузим заново.
    if (hit && typeof hit === 'object' && now - Date.parse(hit.at) < REF_TTL_MS) {
      out.push({ file, url: hit.url });
      continue;
    }
    const mime = MIME[path.extname(file).toLowerCase()];
    if (!mime) {
      out.push({ file, error: 'формат не подходит (нужен png, jpg, webp или gif)' });
      continue;
    }
    try {
      const size = fs.statSync(file).size;
      if (size > MAX_BYTES) {
        out.push({ file, error: 'файл больше 10 МБ' });
        continue;
      }
      const form = new FormData();
      form.append('file', new Blob([fs.readFileSync(file)], { type: mime }), path.basename(file));
      const r = await fetch(upload.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${upload.key}` },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (r.status === 401) throw new Error('ключ аккаунта PurpleSchool не подошёл');
      if (r.status === 429) throw new Error('слишком много загрузок подряд — попробуйте через минуту');
      if (!r.ok) throw new Error(`сервер ответил ${r.status}`);
      const url = ((await r.json()) as { url?: string }).url;
      if (!url || !/^https:\/\//.test(url)) throw new Error('сервер не вернул ссылку');
      cache[file] = { url, at: new Date(now).toISOString() };
      out.push({ file, url });
    } catch (e) {
      const msg = (e as Error).name === 'TimeoutError' ? 'сервер не ответил вовремя' : (e as Error).message;
      trace('mediaRefs', `${path.basename(file)}: ${msg}`);
      out.push({ file, error: msg });
    }
  }
  return out;
}

/** Блок промпта: какие ссылки передавать в reference_images и какие фото загрузить не вышло. */
export function refsBlock(refs: RefUpload[]): string {
  if (!refs.length) return '';
  // Вложения чата хранятся как «<время>-<номер>-имя»: агенту — имя, под которым человек их приложил.
  const name = (f: string) => path.basename(f).replace(/^[a-z0-9]+-\d+-/, '');
  const ok = refs.filter((r) => r.url);
  const failed = refs.filter((r) => !r.url);
  let s = '';
  if (ok.length)
    s += `\n\nПриложенные изображения загружены для generate_image — в reference_images передавай эти ссылки, а не пути к файлам:\n${ok.map((r) => `- ${name(r.file)}: ${r.url}`).join('\n')}`;
  if (failed.length)
    s += `\n\nЭти изображения загрузить не удалось, референсом в generate_image их не передать — скажи об этом человеку:\n${failed.map((r) => `- ${name(r.file)}: ${r.error}`).join('\n')}`;
  return s;
}
