// Сверка вёрстки с макетом по элементам: блоки макета и элементы страницы сопоставляются по имени (каркас из
// design_code помечает каждый элемент data-name), сравниваются положение, размер, цвета, шрифт, скругление,
// поля и отступ. В отличие от попиксельного сравнения, сдвиг одного блока не «краснит» всё ниже, а ответ —
// конкретный: «кнопка «Купить»: ширина 180 вместо 200».
import { normWeight } from './document';
import type { PenNode } from './types';

/** Блок макета: рамка относительно фрейма и то, что стоит сверить. */
export interface MockBox {
  name: string;
  path: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Фон (у текста — цвет текста). */
  color?: string;
  fontSize?: number;
  fontWeight?: number;
  radius?: number;
  padding?: [number, number, number, number];
  gap?: number;
}

/** Элемент страницы — как его собирает pw eval (см. ELEMENTS_SNIPPET): координаты в CSS-пикселях документа. */
export interface PageBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  background?: string;
  color?: string;
  fontSize?: string;
  fontWeight?: string;
  radius?: string;
  padding?: string[];
  gap?: string;
}

/** Что запустить в браузере (pw eval), чтобы собрать элементы страницы с data-name. */
export const ELEMENTS_SNIPPET =
  "() => JSON.stringify([...document.querySelectorAll('[data-name]')].map((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return { name: e.dataset.name, x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height, background: s.backgroundColor, color: s.color, fontSize: s.fontSize, fontWeight: s.fontWeight, radius: s.borderTopLeftRadius, padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft], gap: s.rowGap } }))";

/** Блоки фрейма с именами — в порядке дерева, координаты от угла фрейма. */
export function mockBoxes(frame: PenNode, limit = 400): MockBox[] {
  const out: MockBox[] = [];
  const ox = frame.$.ax;
  const oy = frame.$.ay;
  const solid = (f: unknown): string | undefined => {
    const p = Array.isArray(f) ? f.find((x) => !(x && typeof x === 'object' && (x as { enabled?: boolean }).enabled === false)) : f;
    if (typeof p === 'string') return p;
    if (p && typeof p === 'object' && (p as { type?: string }).type === 'color') return (p as { color?: string }).color;
    return undefined;
  };
  const walk = (n: PenNode, path: string) => {
    if (n.enabled === false || out.length >= limit) return;
    if (n.name) {
      const pad = n.padding == null ? undefined : Array.isArray(n.padding) ? n.padding.map(Number) : [Number(n.padding)];
      const r = n.cornerRadius;
      out.push({
        name: String(n.name),
        path,
        type: n.type,
        x: n.$.ax - ox,
        y: n.$.ay - oy,
        w: n.$.w,
        h: n.$.h,
        color: solid(n.fill),
        fontSize: n.type === 'text' ? n.$.fs : undefined,
        fontWeight: n.type === 'text' ? normWeight(n.fontWeight) : undefined,
        radius: n.type === 'text' ? undefined : Array.isArray(r) ? Number(r[0]) || 0 : Number(r) || 0,
        padding: pad
          ? pad.length === 2
            ? [pad[0], pad[1], pad[0], pad[1]]
            : pad.length === 4
              ? (pad as [number, number, number, number])
              : [pad[0], pad[0], pad[0], pad[0]]
          : undefined,
        gap: n.layout && n.layout !== 'none' ? Number(n.gap) || 0 : undefined,
      });
    }
    for (const c of n.children ?? []) walk(c, `${path}/${c.id ?? ''}`);
  };
  walk(frame, frame.id ?? '');
  return out;
}

/** «rgb(…)», «rgba(…)» или «#…» → [r, g, b, a] (0–255); прозрачный — null. */
function rgba(c: string | undefined): number[] | null {
  if (!c) return null;
  const s = c.trim().toLowerCase();
  const m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const p = m[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    const a = p.length > 3 ? Math.round(p[3] * 255) : 255;
    return a === 0 ? null : [p[0], p[1], p[2], a];
  }
  if (/^#[0-9a-f]{3,8}$/.test(s)) {
    let h = s.slice(1);
    if (h.length <= 4) h = [...h].map((x) => x + x).join('');
    if (h.length === 6) h += 'ff';
    const v = [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2), 16));
    return v[3] === 0 ? null : v;
  }
  return null;
}
const hex = (v: number[]) =>
  `#${v
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .replace(/ff$/, '')}`.toUpperCase();
const px = (s: string | undefined) => (s ? parseFloat(s) : NaN);

export interface ElementDiff {
  name: string;
  path: string;
  issues: string[];
}
export interface ElementsResult {
  matched: number;
  diffs: ElementDiff[];
  /** Блоки макета, которых нет на странице (по имени). */
  missing: { name: string; path: string }[];
  /** Сдвиг начала страницы относительно фрейма (по корню), если корень найден. */
  origin: { x: number; y: number } | null;
}

/**
 * Сопоставить блоки макета и элементы страницы по имени (одноимённые — по порядку) и найти расхождения.
 * Допуски: положение и размер — 2 px, цвет — 6 из 255 по каналу, кегль и прочее — 1 px.
 */
export function compareElements(mock: MockBox[], page: PageBox[], frameName?: string): ElementsResult {
  const byName = new Map<string, PageBox[]>();
  for (const p of page) if (p?.name) (byName.get(p.name) ?? byName.set(p.name, []).get(p.name)!).push(p);
  // Начало координат — корень (элемент с именем фрейма), иначе левый верхний угол документа.
  const root = frameName ? byName.get(frameName)?.[0] : undefined;
  const ox = root?.x ?? 0;
  const oy = root?.y ?? 0;
  const used = new Map<string, number>();
  const diffs: ElementDiff[] = [];
  const missing: { name: string; path: string }[] = [];
  let matched = 0;
  for (const m of mock) {
    const list = byName.get(m.name);
    const k = used.get(m.name) ?? 0;
    const p = list?.[k];
    if (!p) {
      missing.push({ name: m.name, path: m.path });
      continue;
    }
    used.set(m.name, k + 1);
    matched++;
    const issues: string[] = [];
    const near = (a: number, b: number, tol = 2) => Number.isFinite(a) && Math.abs(a - b) <= tol;
    const num = (label: string, got: number, want: number, tol = 2) => {
      if (Number.isFinite(got) && !near(got, want, tol))
        issues.push(`${label} ${Math.round(got * 10) / 10} вместо ${Math.round(want * 10) / 10}`);
    };
    num('x', p.x - ox, m.x);
    num('y', p.y - oy, m.y);
    num('ширина', p.w, m.w);
    num('высота', p.h, m.h);
    const want = rgba(m.color);
    const got = rgba(m.type === 'text' ? p.color : p.background);
    if (want && (!got || Math.max(...want.map((v, i) => Math.abs(v - got[i]))) > 6))
      issues.push(`${m.type === 'text' ? 'цвет текста' : 'фон'} ${got ? hex(got) : 'прозрачный'} вместо ${hex(want)}`);
    if (m.fontSize) num('кегль', px(p.fontSize), m.fontSize, 0.5);
    if (m.fontWeight && p.fontWeight && Number(p.fontWeight) !== m.fontWeight)
      issues.push(`начертание ${p.fontWeight} вместо ${m.fontWeight}`);
    if (m.radius !== undefined) num('скругление', px(p.radius), m.radius, 1);
    if (m.padding && p.padding?.length === 4) {
      const g = p.padding.map(px);
      if (g.some((v, i) => !near(v, m.padding![i], 1)))
        issues.push(`поля ${g.map((v) => Math.round(v)).join(' ')} вместо ${m.padding.map((v) => Math.round(v)).join(' ')}`);
    }
    if (m.gap !== undefined) num('отступ', px(p.gap), m.gap, 1);
    if (issues.length) diffs.push({ name: m.name, path: m.path, issues });
  }
  return { matched, diffs, missing, origin: root ? { x: ox, y: oy } : null };
}
