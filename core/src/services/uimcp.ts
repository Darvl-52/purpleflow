// Карточки интерфейса в чате: агент вызывает ui_show с блоками (текст, числа, таблица, график, кнопки, форма),
// ядро кладёт карточку в текущий ответ, окно рисует её своими компонентами. Нажатие кнопки или отправка формы
// приходит агенту следующим сообщением человека — у всех агентов одинаково, без поддержки с их стороны.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ExtraMcp } from '../agents/common.js';
import { parseUiSurface, type UiPaths } from '../chatui.js';
import { isImageFile, isInside } from '../files.js';
import type { Kernel } from '../kernel.js';
import type { ChatUiSurface } from '../types.js';
import { chatMcpUrl, registerChatMcp } from './appmcp.js';

export const UI_MCP_NAME = 'purpleflow-ui';
export const UI_TOOL_NAMES = ['ui_show'];

/** Ход чата, который сейчас идёт: папка агента (от неё — пути), папка копий картинок и куда класть карточку. Ставит и снимает runChat. */
export interface UiTurn {
  cwd: string;
  images: string;
  put: (surface: ChatUiSurface, id: string) => void;
}
export const uiTurns = new Map<string, UiTurn>();

const MAX_IMAGE = 15 * 1024 * 1024;
/** Имя копии картинки — его и только его отдаёт getChatUiImage. */
export const UI_IMAGE_NAME = /^[0-9a-f-]{36}\.(png|jpe?g|gif|webp|bmp)$/;

/** Пути карточки в ходе: файл — от папки агента (внутри неё — относительный), картинка — копией в папку чата. */
export function uiPaths(turn: Pick<UiTurn, 'cwd' | 'images'>): UiPaths {
  const real = (p: string) => {
    const abs = path.resolve(turn.cwd, p.replace(/^~(?=\/|$)/, process.env.HOME ?? '~'));
    if (!fs.existsSync(abs)) throw new Error(`нет файла ${p}`);
    return abs;
  };
  return {
    file(p) {
      const abs = real(p);
      const root = fs.realpathSync(turn.cwd);
      const full = fs.realpathSync(abs);
      return isInside(root, full) ? path.relative(root, full).split(path.sep).join('/') : abs;
    },
    image(p) {
      const abs = real(p);
      if (!isImageFile(abs)) throw new Error('нужна картинка: png, jpg, gif, webp или bmp');
      const st = fs.statSync(abs);
      if (!st.isFile()) throw new Error('это не файл');
      if (st.size > MAX_IMAGE) throw new Error('картинка больше 15 МБ');
      const name = `${crypto.randomUUID()}${path.extname(abs).toLowerCase()}`;
      fs.mkdirSync(turn.images, { recursive: true });
      // Копия: агент может перезаписать или удалить файл, а карточка в истории останется.
      fs.copyFileSync(abs, path.join(turn.images, name));
      return name;
    },
  };
}

const SCHEMA = {
  type: 'object',
  required: ['blocks'],
  properties: {
    title: { type: 'string' },
    blocks: {
      type: 'array',
      description: 'Блоки по порядку, каждый — объект с type.',
      items: {
        type: 'object',
        required: ['type'],
        properties: { type: { enum: ['text', 'stats', 'table', 'chart', 'buttons', 'form', 'files', 'image'] } },
      },
    },
  },
};

const DESCRIPTION = [
  'Показать человеку в чате карточку интерфейса: когда ему нужно выбрать, заполнить поля или увидеть числа и график. Не для обычного ответа — его пиши текстом.',
  'Блоки (blocks, по порядку):',
  '- {type:"text", text, tone?:"info"|"success"|"warning"|"danger"} — абзац, Markdown; с tone — плашкой (упали тесты, нужно решение, опасное действие);',
  '- {type:"stats", items:[{label, value, hint?}]} — крупные числа;',
  '- {type:"table", columns:[…], rows:[[…]]};',
  '- {type:"chart", kind:"bar"|"line"|"donut", labels:[…], series:[{name, values:[числа, по одному на label]}], unit?, title?} — bar: сравнение (stacked:true — состав, столбцы друг на друге; horizontal:true — топ с длинными подписями), line: динамика, donut: доли целого (один ряд, до 10 долей);',
  '- {type:"buttons", items:[{label, value?, tone?:"primary"|"danger", hint?}]} — нажатие отправит тебе value (или label) сообщением; с hint — варианты карточками (выбор подхода: подпись + пояснение, плюсы и минусы);',
  '- {type:"files", items:[{path, line?, label?}]} — ссылки на файлы (путь от рабочей папки или абсолютный), открываются в приложении;',
  '- {type:"image", path | url, caption?} — картинка: файл (скриншот, макет) или https-ссылка;',
  '- {type:"form", fields:[…], submit?} — одна на карточку; поле {kind, name, label, …}: text|textarea|number (min,max)|select|radio (options:[{label,value?}])|checkboxes (options)|checkbox; value — начальное, required — обязательное. Отправка пришлёт тебе значения сообщением.',
  'С кнопками или формой: после ui_show закончи ход и жди — ответ человека придёт следующим сообщением.',
].join('\n');

const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

registerChatMcp('ui', {
  name: UI_MCP_NAME,
  tools: [{ name: 'ui_show', description: DESCRIPTION, inputSchema: SCHEMA }],
  call: async (_k, chatId, name, args) => {
    if (name !== 'ui_show') return text(`Нет инструмента ${name}`, true);
    const turn = uiTurns.get(chatId);
    if (!turn) return text('Ход чата уже закончился — карточку некуда показать.', true);
    const r = parseUiSurface(args, uiPaths(turn));
    if ('error' in r) return text(`Карточка не показана: ${r.error}. Исправь и вызови ui_show снова.`, true);
    turn.put(r.surface, crypto.randomUUID());
    const waits = r.surface.blocks.some((b) => b.type === 'buttons' || b.type === 'form');
    return text(waits ? 'Карточка показана. Закончи ход: ответ человека придёт следующим сообщением.' : 'Карточка показана.');
  },
});

/** MCP карточек на ход чата. */
export async function uiMcp(k: Kernel, chatId: string): Promise<ExtraMcp | null> {
  const url = await chatMcpUrl(k, 'ui', chatId);
  return url ? { name: UI_MCP_NAME, url, tools: UI_TOOL_NAMES } : null;
}
