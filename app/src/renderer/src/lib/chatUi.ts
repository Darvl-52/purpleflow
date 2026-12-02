// Карточка ui_show: что уходит агенту по кнопке и форме, и шкала графика.
import type { ChatUiField, ChatUiOption, ChatUiSurface } from '@purpleflow/core';

export type UiValue = string | string[] | boolean;
export type UiValues = Record<string, UiValue>;

/** Путь абсолютный (вне папки чата): такой открывает система, относительный — вкладка «Файлы». */
export const isAbsPath = (p: string) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(p);

/** Подпись ссылки на файл: label или имя файла; папка — отдельно, приглушённо. */
export function fileRefParts(r: { path: string; line?: number; label?: string }): { name: string; dir: string } {
  const parts = r.path.split(/[\\/]/);
  const base = parts.pop() || r.path;
  const name = `${r.label ?? base}${r.line ? `:${r.line}` : ''}`;
  return { name, dir: r.label ? r.path : parts.join('/') };
}

/** Ключ варианта: то, что уйдёт агенту. */
export const optKey = (o: ChatUiOption) => o.value ?? o.label;

/** Начальные значения формы — из value полей. */
export function initialValues(fields: ChatUiField[]): UiValues {
  const v: UiValues = {};
  for (const f of fields) {
    if (f.kind === 'checkbox') v[f.name] = Boolean(f.value);
    else if (f.kind === 'checkboxes') v[f.name] = f.value ?? [];
    else v[f.name] = f.value == null ? '' : String(f.value);
  }
  return v;
}

/** Незаполненные обязательные поля (их подписи). */
export function missing(fields: ChatUiField[], values: UiValues): string[] {
  return fields.filter((f) => 'required' in f && f.required && !String(values[f.name] ?? '').trim()).map((f) => f.label);
}

/** Число вне min/max — подпись поля с пояснением. */
export function outOfRange(fields: ChatUiField[], values: UiValues): string[] {
  const out: string[] = [];
  for (const f of fields) {
    if (f.kind !== 'number') continue;
    const raw = String(values[f.name] ?? '').trim();
    if (!raw) continue;
    const n = Number(raw.replace(',', '.'));
    if (!Number.isFinite(n)) out.push(`${f.label}: не число`);
    else if (f.min != null && n < f.min) out.push(`${f.label}: не меньше ${f.min}`);
    else if (f.max != null && n > f.max) out.push(`${f.label}: не больше ${f.max}`);
  }
  return out;
}

/** Как показать выбранный вариант: подпись, а если агент дал своё значение — и его. */
const shown = (f: { options: ChatUiOption[] }, key: string) => {
  const o = f.options.find((x) => optKey(x) === key);
  if (!o) return key;
  return o.value && o.value !== o.label ? `${o.label} (${o.value})` : o.label;
};

/** Сообщение агенту по отправке формы: заголовок и «подпись: значение» по строке. */
export function formAnswer(surface: ChatUiSurface, fields: ChatUiField[], values: UiValues): string {
  const lines = fields.map((f) => {
    const v = values[f.name];
    let text: string;
    if (f.kind === 'checkbox') text = v ? 'да' : 'нет';
    else if (f.kind === 'checkboxes') text = (v as string[]).length ? (v as string[]).map((k) => shown(f, k)).join(', ') : '—';
    else if (f.kind === 'select' || f.kind === 'radio') text = v ? shown(f, v as string) : '—';
    else {
      const s = String(v ?? '').trim();
      text = !s ? '—' : s.includes('\n') ? `\n${s.replace(/^/gm, '  ')}` : s;
    }
    return `- ${f.label}: ${text}`;
  });
  return `${surface.title ?? 'Форма'}:\n${lines.join('\n')}`;
}

/** «Круглая» верхняя граница шкалы и деления: 0…max, 4 шага. Отрицательные — от min. */
export function niceScale(values: number[]): { min: number; max: number; ticks: number[] } {
  let lo = Math.min(0, ...values);
  let hi = Math.max(0, ...values);
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Number(t.toPrecision(12)));
  return { min: lo, max: hi, ticks };
}

/** Столбцы друг на друге: по каждой подписи — суммы положительных и отрицательных (для шкалы). */
export function stackTotals(series: { values: number[] }[], n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let up = 0;
    let down = 0;
    for (const s of series) {
      const v = s.values[i] ?? 0;
      if (v >= 0) up += v;
      else down += v;
    }
    out.push(up, down);
  }
  return out;
}

/** Доли кольца: углы от верха по часовой (радианы) и процент; нулевые доли — без дуги. */
export function donutSlices(values: number[]): { from: number; to: number; pct: number }[] {
  const total = values.reduce((a, v) => a + Math.max(0, v), 0) || 1;
  let at = 0;
  return values.map((v) => {
    const share = Math.max(0, v) / total;
    const from = at;
    at += share * Math.PI * 2;
    return { from, to: at, pct: share * 100 };
  });
}

/** Процент доли: целый, а меньше 10 — с десятой. */
export const pctText = (p: number) => `${p >= 10 || p === 0 ? Math.round(p) : p.toFixed(1).replace('.', ',')}%`;

/** Число на оси и в подсказке: коротко, по-русски. */
export function fmt(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${Number((n / 1e6).toFixed(1)).toLocaleString('ru-RU')} млн`;
  if (a >= 1e4) return `${Number((n / 1e3).toFixed(1)).toLocaleString('ru-RU')} тыс`;
  return Number(n.toFixed(2)).toLocaleString('ru-RU');
}
