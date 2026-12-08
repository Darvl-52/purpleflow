// Инструменты агента для быстрого старта: сводка стиля экрана одним ответом и копия экрана или блока по образцу.
// Без них агент узнавал стиль обходом узлов по одному (десятки вызовов, каждый — весь контекст заново)
// и собирал новый экран с нуля.
import { newId, OpError, type DesignOp, type RawNode, type RawPen } from './ops';

type Count = Map<string, number>;
const bump = (m: Count, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const val = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

/** Цвет заливки или обводки: токен, hex, градиент или картинка — коротко. */
function paint(v: unknown): string | null {
  if (v === undefined || v === null || v === false) return null;
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(paint).filter(Boolean).join(' + ') || null;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o.enabled === false) return null;
    if (o.type === 'image') return 'картинка';
    if (typeof o.type === 'string' && o.type.includes('gradient')) return `градиент ${o.type}`;
    if (typeof o.color === 'string') return o.color;
    if (o.fill !== undefined) return paint(o.fill);
  }
  return null;
}

/** Самые частые: «значение ×N», через запятую; не больше max. */
function top(m: Count, max = 8): string {
  return [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([k, n]) => (n > 1 ? `${k} ×${n}` : k))
    .join(', ');
}

/**
 * Чем экран (или блок) пользуется на самом деле: стили текста с примером, цвета текста, заливок и обводок,
 * скругления, отступы и шаги, тени, компоненты и иконки. Значения — как в файле: токен ($имя) виден токеном.
 * names — имена компонентов по ref (свои и общей системы), чтобы в сводке было «Кнопка», а не «ds:x8Fk2».
 */
export function styleDigest(root: RawNode, names: (ref: string) => string | undefined = () => undefined): string {
  const textStyles = new Map<string, { n: number; sample: string }>();
  const textColors: Count = new Map();
  const fills: Count = new Map();
  const strokes: Count = new Map();
  const radii: Count = new Map();
  const paddings: Count = new Map();
  const gaps: Count = new Map();
  const shadows: Count = new Map();
  const refs: Count = new Map();
  const icons: Count = new Map();
  let nodes = 0;
  const walk = (n: RawNode, d: number) => {
    nodes++;
    if (n.enabled === false) return;
    if (n.type === 'text') {
      const key = [n.fontFamily, n.fontSize, n.fontWeight, n.lineHeight !== undefined ? `/${val(n.lineHeight)}` : '']
        .filter((x) => x !== undefined && x !== '')
        .map(val)
        .join(' ');
      const t = textStyles.get(key || 'по умолчанию') ?? { n: 0, sample: '' };
      t.n++;
      if (!t.sample && typeof n.content === 'string') t.sample = n.content.replace(/\s+/g, ' ').slice(0, 30);
      textStyles.set(key || 'по умолчанию', t);
      const c = paint(n.fill);
      if (c) bump(textColors, c);
    } else {
      const f = paint(n.fill);
      if (f && d > 0) bump(fills, f);
      if (n.type === 'icon') bump(icons, `${val(n.library ?? '')}${n.width !== undefined ? ` ${val(n.width)}` : ''}`.trim());
    }
    const s = paint((n.stroke as Record<string, unknown> | undefined)?.fill ?? n.stroke);
    if (s)
      bump(
        strokes,
        `${s}${(n.stroke as Record<string, unknown> | undefined)?.thickness !== undefined ? ` ${val((n.stroke as Record<string, unknown>).thickness)}px` : ''}`,
      );
    if (n.cornerRadius !== undefined && n.cornerRadius !== 0) bump(radii, val(n.cornerRadius));
    if (n.padding !== undefined && n.padding !== 0) bump(paddings, val(n.padding));
    if (n.gap !== undefined && n.gap !== 0) bump(gaps, val(n.gap));
    if (n.effect)
      for (const e of Array.isArray(n.effect) ? n.effect : [n.effect])
        if (e && (e as { enabled?: boolean }).enabled !== false) bump(shadows, val(e).slice(0, 90));
    if (n.type === 'ref' && typeof n.ref === 'string') bump(refs, names(n.ref) ? `${names(n.ref)} (${n.ref})` : n.ref);
    n.children?.forEach((c) => walk(c, d + 1));
  };
  walk(root, 0);

  const out = [
    `${root.type} ${root.id ?? ''} «${val(root.name ?? '')}» ${val(root.width ?? '?')}×${val(root.height ?? '?')}${root.layout && root.layout !== 'none' ? `, ${val(root.layout)}` : ''}${root.padding !== undefined ? `, отступы ${val(root.padding)}` : ''}${root.gap !== undefined ? `, шаг ${val(root.gap)}` : ''}${paint(root.fill) ? `, фон ${paint(root.fill)}` : ''} — узлов ${nodes}`,
  ];
  if (textStyles.size)
    out.push(
      `Текст (шрифт кегль начертание /интерлиньяж):\n${[...textStyles]
        .sort((a, b) => b[1].n - a[1].n)
        .slice(0, 12)
        .map(([k, t]) => `  ${k} ×${t.n}${t.sample ? ` — «${t.sample}»` : ''}`)
        .join('\n')}`,
    );
  const row = (title: string, m: Count, max?: number) => m.size && out.push(`${title}: ${top(m, max)}`);
  row('Цвет текста', textColors);
  row('Заливки', fills, 10);
  row('Обводки', strokes);
  row('Скругления', radii);
  row('Отступы', paddings);
  row('Шаги', gaps);
  row('Тени', shadows, 4);
  row('Компоненты', refs, 12);
  row('Иконки', icons);
  return out.join('\n');
}

/** Где лежит узел: список-владелец и позиция. Узел внутри экземпляра («экземпляр/узел») — не годится. */
function place(raw: RawPen, id: string): { owner: RawNode[]; index: number; parent: RawNode | null } {
  const walk = (list: RawNode[], parent: RawNode | null): ReturnType<typeof place> | undefined => {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return { owner: list, index: i, parent };
      const hit = list[i].children && walk(list[i].children!, list[i]);
      if (hit) return hit;
    }
  };
  const hit = walk(raw.children, null);
  if (!hit) throw new OpError(id.includes('/') ? 'Копировать можно узел макета, а не узел внутри экземпляра' : `Нет узла ${id}`);
  return hit;
}

export interface CloneOptions {
  /** Куда: родитель (null — верхний уровень) и позиция; по умолчанию — рядом с образцом. */
  parent?: string | null;
  index?: number;
  /** Для фрейма верхнего уровня: координаты; по умолчанию — правее образца на 100. */
  x?: number;
  y?: number;
  /** Свойства копии по id узлов образца: { "<id образца>": { content: "…", fill: "…" } }. Ключ — id самого образца: свойства корня копии. */
  changes?: Record<string, Record<string, unknown>>;
  /** Замена текстов по всей копии: точное совпадение content → новое. */
  texts?: Record<string, string>;
}

/**
 * Копия экрана или блока по образцу: новые id, правки сразу. Копия — обычные узлы: компонент-образец
 * становится не вторым компонентом, а копией без reusable; экземпляры внутри остаются экземплярами.
 * Возвращает операцию вставки и соответствие id образца → id копии.
 */
export function cloneOps(raw: RawPen, id: string, o: CloneOptions = {}): { ops: DesignOp[]; ids: Map<string, string>; root: string } {
  const at = place(raw, id);
  const taken = new Set<string>();
  const index = (list: RawNode[]) => list.forEach((n) => (n.id && taken.add(n.id), n.children && index(n.children)));
  index(raw.children);
  const ids = new Map<string, string>();
  const unknown = new Set(Object.keys(o.changes ?? {}));
  const copy = (n: RawNode): RawNode => {
    const c: RawNode = structuredClone({ ...n, children: undefined }) as RawNode;
    delete c.children;
    delete c.reusable;
    const fresh = newId((x) => taken.has(x));
    taken.add(fresh);
    if (n.id) {
      ids.set(n.id, fresh);
      const ch = o.changes?.[n.id];
      if (ch) {
        unknown.delete(n.id);
        for (const [k, v] of Object.entries(ch)) {
          if (k === 'id' || k === 'children') throw new OpError(`Свойство ${k} так не меняется`);
          if (v === null) delete c[k];
          else c[k] = structuredClone(v);
        }
      }
    }
    c.id = fresh;
    if (o.texts && typeof c.content === 'string' && o.texts[c.content] !== undefined) c.content = o.texts[c.content];
    if (n.children) c.children = n.children.map(copy);
    return c;
  };
  const node = copy(at.owner[at.index]);
  if (unknown.size) throw new OpError(`В образце ${id} нет узлов: ${[...unknown].join(', ')}`);
  const parent = o.parent !== undefined ? o.parent : at.parent ? at.parent.id! : null;
  const sameOwner = parent === (at.parent?.id ?? null);
  if (parent === null) {
    const src = at.owner[at.index];
    const w = typeof src.width === 'number' ? src.width : 0;
    node.x = o.x ?? (typeof src.x === 'number' ? src.x : 0) + w + 100;
    node.y = o.y ?? (typeof src.y === 'number' ? src.y : 0);
  } else {
    if (o.x !== undefined) node.x = o.x;
    if (o.y !== undefined) node.y = o.y;
  }
  const ins: DesignOp = { op: 'insert', parent, node, index: o.index ?? (sameOwner ? at.index + 1 : undefined) };
  return { ops: [ins], ids, root: node.id! };
}
