// Сборка дизайн-системы из готового макета: найти блоки, нарисованные копиями (док, шапка, поле, карточка), сделать
// один из них компонентом и заменить остальные копии его экземплярами — с теми же текстами и цветами.
import { OpError, type DesignOp, type RawNode, type RawPen } from './ops';

/** Устройство узла без содержимого: тип, раскладка, дети по порядку. Тексты, цвета, размеры, имена не входят. */
function shape(n: RawNode, memo: Map<RawNode, string>, intern: Map<string, string>): string {
  const hit = memo.get(n);
  if (hit) return hit;
  let key = n.type ?? '?';
  if (n.type === 'frame') key += `:${String(n.layout ?? 'horizontal')}`;
  if (n.type === 'ref') key += `:${String(n.ref)}`;
  if (n.children?.length) key += `[${n.children.map((c) => shape(c, memo, intern)).join(',')}]`;
  // Длинные строки — коротким номером: макет в десятки тысяч узлов, ключи вложены друг в друга.
  let id = intern.get(key);
  if (!id) intern.set(key, (id = `s${intern.size}`));
  memo.set(n, id);
  return id;
}

const size = (n: RawNode): number => 1 + (n.children ?? []).reduce((s, c) => s + size(c), 0);

export interface RepeatGroup {
  /** Самое частое имя среди копий (или тип). */
  name: string;
  /** Узлов в одной копии. */
  nodes: number;
  /** Копии: id и экран (фрейм верхнего уровня), где она стоит. */
  copies: { id: string; screen: string }[];
}

/**
 * Блоки, нарисованные копиями: одинаковое устройство (типы, раскладка, порядок детей) в нескольких местах — от
 * minCopies раз, от minNodes узлов. Экраны целиком, компоненты и то, что уже внутри компонентов, не считаются;
 * группа, все копии которой — части копий более крупной группы, не показывается отдельно.
 */
export function findRepeats(
  raw: RawPen,
  o: { minCopies?: number; minNodes?: number; limit?: number; nested?: boolean } = {},
): RepeatGroup[] {
  const minCopies = o.minCopies ?? 3;
  const minNodes = o.minNodes ?? 4;
  const memo = new Map<RawNode, string>();
  const intern = new Map<string, string>();
  const groups = new Map<string, { nodes: number; items: { n: RawNode; screen: RawNode; parent: RawNode }[] }>();
  const walk = (n: RawNode, screen: RawNode, parent: RawNode | null) => {
    if (n.reusable) return;
    if (parent && n.id && n.children?.length) {
      const nodes = size(n);
      if (nodes >= minNodes) {
        const k = shape(n, memo, intern);
        let g = groups.get(k);
        if (!g) groups.set(k, (g = { nodes, items: [] }));
        g.items.push({ n, screen, parent });
      }
    }
    if (n.type !== 'ref') n.children?.forEach((c) => walk(c, screen, n));
  };
  for (const top of raw.children) walk(top, top, null);

  const found = [...groups.entries()].filter(([, g]) => g.items.length >= minCopies);
  // Вложенная группа, все копии которой сидят в копиях одной более крупной группы, — часть того блока.
  const owner = new Map<RawNode, string>();
  for (const [k, g] of found) for (const it of g.items) owner.set(it.n, k);
  const inside = (n: RawNode, parentOf: Map<RawNode, RawNode>): string | undefined => {
    for (let p = parentOf.get(n); p; p = parentOf.get(p)) if (owner.has(p)) return owner.get(p);
  };
  const parentOf = new Map<RawNode, RawNode>();
  const link = (n: RawNode) => n.children?.forEach((c) => (parentOf.set(c, n), link(c)));
  raw.children.forEach(link);
  const out: (RepeatGroup & { score: number })[] = [];
  for (const [k, g] of found) {
    const outer = g.items.map((it) => inside(it.n, parentOf));
    if (
      !o.nested &&
      outer.every((x) => x !== undefined && x !== k && x === outer[0]) &&
      found.find(([kk]) => kk === outer[0])![1].items.length >= g.items.length
    )
      continue;
    const names = new Map<string, number>();
    for (const it of g.items) if (it.n.name) names.set(String(it.n.name), (names.get(String(it.n.name)) ?? 0) + 1);
    const name = [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? String(g.items[0].n.type);
    out.push({
      name,
      nodes: g.nodes,
      copies: g.items.map((it) => ({ id: it.n.id!, screen: String(it.screen.name ?? it.screen.id) })),
      score: g.items.length * g.nodes,
    });
  }
  return out
    .sort((a, b) => b.score - a.score)
    .slice(0, o.limit ?? 30)
    .map(({ score: _score, ...g }) => g);
}

/** Где лежит узел: владелец-список, позиция, родитель. Узел внутри экземпляра не годится. */
function place(raw: RawPen, id: string): { owner: RawNode[]; index: number; parent: RawNode | null } {
  const walk = (list: RawNode[], parent: RawNode | null): ReturnType<typeof place> | undefined => {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return { owner: list, index: i, parent };
      if (list[i].type === 'ref') continue;
      const hit = list[i].children && walk(list[i].children!, list[i]);
      if (hit) return hit;
    }
  };
  const hit = walk(raw.children, null);
  if (!hit) throw new OpError(id.includes('/') ? 'Заменить можно блок макета, а не узел внутри экземпляра' : `Нет узла ${id}`);
  return hit;
}

/** Свойства, которые у экземпляра — свои, а не переопределение: место, размер в родителе, вид в слоях. */
const OWN = new Set([
  'id',
  'type',
  'children',
  'reusable',
  'ref',
  'descendants',
  'x',
  'y',
  'width',
  'height',
  'layoutPosition',
  'rotation',
  'enabled',
  'name',
  'metadata',
]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Чем копия отличается от мастера: свойства копии, которых у мастера нет или они другие; лишние у мастера — null. */
function diff(copy: RawNode, master: RawNode, skip: Set<string>): Record<string, unknown> {
  const d: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(copy)) if (!skip.has(k) && !same(v, master[k])) d[k] = structuredClone(v);
  for (const k of Object.keys(master)) if (!skip.has(k) && !(k in copy)) d[k] = null;
  return d;
}
const CHILD_SKIP = new Set(['id', 'children', 'reusable', 'descendants']);

/**
 * Заменить копию блока экземпляром компонента: устройство должно совпадать (как в findRepeats). Отличия копии —
 * тексты, цвета, иконки, размеры внутри — ложатся переопределениями экземпляра (descendants), так что на холсте
 * ничего не меняется. Экземпляр получает id копии и её место. Отмена — одной правкой.
 */
export function replaceWithInstanceOps(raw: RawPen, id: string, component: string): DesignOp[] {
  const at = place(raw, id);
  const copy = at.owner[at.index];
  let master: RawNode | undefined;
  const find = (list: RawNode[]): void => {
    for (const n of list) {
      if (master) return;
      if (n.id === component) master = n;
      else if (n.children && n.type !== 'ref') find(n.children);
    }
  };
  find(raw.children);
  if (!master) throw new OpError(`Нет компонента ${component}`);
  if (!master.reusable) throw new OpError(`${component} — не компонент: сначала сделай его компонентом (make)`);
  if (copy === master) throw new OpError(`${id} — сам компонент`);
  const memo = new Map<RawNode, string>();
  const intern = new Map<string, string>();
  if (shape({ ...copy, reusable: undefined }, memo, intern) !== shape({ ...master, reusable: undefined }, memo, intern))
    throw new OpError(`${id} устроен иначе, чем компонент ${component}: заменить нельзя`);

  const descendants: Record<string, Record<string, unknown>> = {};
  const pair = (c: RawNode, m: RawNode, prefix: string) => {
    (c.children ?? []).forEach((cc, i) => {
      const mm = m.children![i];
      const key = prefix ? `${prefix}/${mm.id}` : String(mm.id);
      const d = diff(cc, mm, CHILD_SKIP);
      for (const k of Object.keys(d)) if (d[k] === null) delete d[k];
      if (Object.keys(d).length) descendants[key] = d;
      if (cc.type !== 'ref') pair(cc, mm, key);
      // Вложенный экземпляр: его переопределения — путём через него, свои у мастера остаются под ними.
      else
        for (const [sub, ov] of Object.entries((cc.descendants ?? {}) as Record<string, Record<string, unknown>>))
          if (!same(ov, (mm.descendants as Record<string, unknown> | undefined)?.[sub])) descendants[`${key}/${sub}`] = structuredClone(ov);
    });
  };
  pair(copy, master, '');
  const inst: RawNode = { type: 'ref', id: copy.id, ref: component };
  for (const k of ['name', 'x', 'y', 'layoutPosition', 'rotation', 'enabled', 'metadata'] as const)
    if (copy[k] !== undefined) inst[k] = structuredClone(copy[k]);
  if (!same(copy.width, master.width) && copy.width !== undefined) inst.width = copy.width;
  if (!same(copy.height, master.height) && copy.height !== undefined) inst.height = copy.height;
  const own = diff(copy, master, OWN);
  for (const [k, v] of Object.entries(own)) if (v !== null) inst[k] = v;
  if (Object.keys(descendants).length) inst.descendants = descendants;
  const parent = at.parent ? at.parent.id! : null;
  return [
    { op: 'remove', path: id },
    { op: 'insert', parent, index: at.index, node: inst },
  ];
}
