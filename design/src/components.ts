// Компоненты: сделать узел компонентом, отвязать экземпляр, перенести компонент в общую систему (библиотеку .lib.pen).
// Всё — операциями над исходником (ops.ts): одни и те же для инспектора и агента, отмена — обратными операциями.
//
// Компонент — узел с reusable: true; экземпляр — { type: 'ref', ref: '<id>' } (из общей системы — 'ds:<id>'),
// правки внутри экземпляра — в его descendants по пути «id/id».

import { qualifyLibrary } from './document';
import { newId, OpError, type DesignOp, type RawNode, type RawPen } from './ops';
import type { PenFile } from './types';

interface Spot {
  node: RawNode;
  parent: string | null;
  index: number;
}

/** Узел исходника по id: где лежит (родитель и место). Внутри экземпляров не ищет — там узлы компонента. */
function find(raw: RawPen, id: string): Spot | null {
  let hit: Spot | null = null;
  const walk = (list: RawNode[], parent: string | null) => {
    for (let i = 0; i < list.length && !hit; i++) {
      const n = list[i];
      if (n.id === id) hit = { node: n, parent, index: i };
      else if (Array.isArray(n.children)) walk(n.children, n.id ?? parent);
    }
  };
  walk(raw.children, null);
  return hit;
}

function spotOf(raw: RawPen, path: string): Spot {
  if (path.includes('/')) throw new OpError('Узел внутри экземпляра — часть компонента: выберите сам экземпляр или компонент');
  const s = find(raw, path);
  if (!s) throw new OpError(`Нет узла ${path}`);
  return s;
}

function eachNode(list: RawNode[] | undefined, fn: (n: RawNode) => void) {
  for (const n of list ?? []) {
    fn(n);
    if (Array.isArray(n.children)) eachNode(n.children, fn);
  }
}

const allIds = (raw: RawPen) => {
  const s = new Set<string>();
  eachNode(raw.children, (n) => n.id && s.add(n.id));
  return s;
};

/** Компоненты файла (узлы reusable), в порядке документа. */
export function componentsOf(raw: RawPen | null): RawNode[] {
  const out: RawNode[] = [];
  eachNode(raw?.children, (n) => n.reusable === true && out.push(n));
  return out;
}

/** id экземпляров компонента ref («id» своего, «ds:id» из общей системы) в файле. */
export function instancesOf(raw: RawPen | null, ref: string): string[] {
  const out: string[] = [];
  eachNode(raw?.children, (n) => n.type === 'ref' && n.ref === ref && n.id && out.push(n.id));
  return out;
}

/** Сделать узел компонентом: его копии ставятся экземплярами, правка компонента меняет их все. */
export function makeComponentOps(raw: RawPen, path: string): DesignOp[] {
  const { node } = spotOf(raw, path);
  if (node.type === 'ref') throw new OpError('Это уже экземпляр компонента');
  if (node.reusable === true) return [];
  return [{ op: 'set', path, props: { reusable: true } }];
}

/** Перестать быть компонентом — только если экземпляров нет: иначе они остались бы пустыми рамками. */
export function unmakeComponentOps(raw: RawPen, path: string): DesignOp[] {
  const { node } = spotOf(raw, path);
  if (node.reusable !== true) return [];
  const used = instancesOf(raw, path).length;
  if (used) throw new OpError(`У компонента ${used} экземпл. — сначала отвяжите их`);
  return [{ op: 'set', path, props: { reusable: null } }];
}

/** Экземпляр компонента ref для вставки (id выдастся при вставке). */
export function instanceNode(ref: string, at?: { x: number; y: number }): RawNode {
  return { type: 'ref', ref, ...(at ? { x: Math.round(at.x), y: Math.round(at.y) } : {}) };
}

// Свойства экземпляра, которые не переносятся в отвязанную копию.
const SKIP_ON_REF = new Set(['type', 'ref', 'descendants', 'children', 'id']);

/** Потомок по id — в глубину, не заходя в экземпляры (у них в исходнике нет детей): как раскрытие в document.ts. */
function findIn(root: RawNode, id: string): { node: RawNode; owner: RawNode[]; index: number } | null {
  const stack: RawNode[] = [root];
  while (stack.length) {
    const cur = stack.pop()!;
    const kids = cur.children;
    if (!Array.isArray(kids)) continue;
    for (let i = 0; i < kids.length; i++) if (kids[i]?.id === id) return { node: kids[i], owner: kids, index: i };
    for (let i = kids.length - 1; i >= 0; i--) if (kids[i]) stack.push(kids[i]);
  }
  return null;
}

/** Переопределение экземпляра — в копию компонента. Путь через вложенный экземпляр уходит в его descendants. */
function applyOverride(root: RawNode, segs: string[], ov: Record<string, unknown>) {
  let cur = root;
  for (let i = 0; i < segs.length; i++) {
    const hit = findIn(cur, segs[i]);
    if (!hit) return;
    const rest = segs.slice(i + 1);
    if (rest.length && hit.node.type === 'ref') {
      const d = (hit.node.descendants ??= {}) as Record<string, Record<string, unknown>>;
      const key = rest.join('/');
      d[key] = { ...d[key], ...structuredClone(ov) };
      return;
    }
    if (!rest.length) {
      const o = structuredClone(ov);
      if (typeof o.type === 'string') hit.owner[hit.index] = { ...(o as RawNode), id: hit.node.id };
      else for (const [k, v] of Object.entries(o)) hit.node[k] = v;
      return;
    }
    cur = hit.node;
  }
}

/**
 * Отвязать экземпляр: на его месте — обычная копия компонента с его переопределениями (связь с компонентом
 * пропадает, правки компонента её больше не меняют). Компонент общей системы — с её токенами «$ds:имя».
 */
export function detachOps(raw: RawPen, path: string, imports: Record<string, RawPen> = {}): DesignOp[] {
  const { node: inst, parent, index } = spotOf(raw, path);
  if (inst.type !== 'ref') throw new OpError('Отвязать можно только экземпляр компонента');
  const ref = String(inst.ref ?? '');
  let master: RawNode | undefined;
  const at = ref.indexOf(':');
  if (at > 0) {
    const lib = imports[ref.slice(0, at)];
    if (!lib) throw new OpError(`Общая система «${ref.slice(0, at)}» не открыта`);
    master = qualifyLibrary(ref.slice(0, at), lib as unknown as PenFile).nodes.get(ref) as RawNode | undefined;
  } else master = find(raw, ref)?.node;
  if (!master) throw new OpError(`Компонент ${ref} не найден`);

  const copy = structuredClone(master);
  delete copy.reusable;
  for (const [k, v] of Object.entries(inst)) if (!SKIP_ON_REF.has(k)) copy[k] = structuredClone(v);
  if (Array.isArray(inst.children)) copy.children = structuredClone(inst.children);
  for (const [p, ov] of Object.entries((inst.descendants ?? {}) as Record<string, Record<string, unknown>>))
    applyOverride(copy, p.split('/'), ov);
  // Свои id у копий узлов: в файле id уникальны, а те же узлы есть в самом компоненте.
  const taken = allIds(raw);
  const seen = new Set<string>();
  eachNode(copy.children, (n) => {
    n.id = newId((id) => taken.has(id) || seen.has(id));
    seen.add(n.id);
  });
  copy.id = inst.id;
  return [
    { op: 'remove', path },
    { op: 'insert', parent, index, node: copy },
  ];
}

/** Ссылки поддерева (токены, экземпляры, оси тем) — каждая строка через fix; ключи theme — через fixAxis. */
function rewrite(n: unknown, fix: (s: string, key: string) => string, fixAxis: (a: string) => string, key = ''): unknown {
  if (typeof n === 'string') return fix(n, key);
  if (Array.isArray(n)) return n.map((x) => rewrite(x, fix, fixAxis, key));
  if (n && typeof n === 'object') {
    const o = n as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'theme' && v && typeof v === 'object' && !Array.isArray(v))
        o[k] = Object.fromEntries(Object.entries(v).map(([a, x]) => [fixAxis(a), x]));
      else if (k === 'descendants' && v && typeof v === 'object')
        o[k] = Object.fromEntries(Object.entries(v).map(([p, x]) => [p, rewrite(x, fix, fixAxis)]));
      else o[k] = rewrite(v, fix, fixAxis, k);
    }
    return o;
  }
  return n;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Перенести блок в общую систему: в библиотеке появляется компонент (копия блока), в макете на месте блока —
 * его экземпляр. Свои токены макета едут вместе с ним (в системе есть такой же — берётся он), ссылки «$ds:имя» и
 * компоненты «ds:id» становятся своими для системы. Блок — уже компонент макета: его экземпляры переводятся
 * на компонент системы.
 *
 * size — размер блока на холсте: «fill_container» и «fit_content» у верхнего уровня системы не на что опереть,
 * у компонента они становятся числами, а у экземпляра остаются, как были.
 * rebase — путь картинки относительно макета → относительно системы (она может лежать в другой папке).
 */
export function toLibraryOps(
  raw: RawPen,
  lib: RawPen,
  path: string,
  alias: string,
  opts: { size?: { w: number; h: number }; rebase?: (url: string) => string } = {},
): { libOps: DesignOp[]; mockOps: DesignOp[]; ref: string } {
  const { node, parent, index } = spotOf(raw, path);
  if (node.type === 'ref') throw new OpError('Это экземпляр — в систему переносится сам компонент');
  const local: string[] = [];
  const foreign: string[] = [];
  eachNode([node], (n) => {
    if (n.type !== 'ref' || n === node) return;
    const r = String(n.ref ?? '');
    if (!r.includes(':')) local.push(r);
    else if (!r.startsWith(`${alias}:`)) foreign.push(r);
  });
  if (local.length)
    throw new OpError(`Внутри — экземпляры компонентов макета (${[...new Set(local)].join(', ')}): сначала перенесите их в систему`);
  if (foreign.length) throw new OpError(`Внутри — компоненты другой системы (${[...new Set(foreign)].join(', ')})`);

  const libOps: DesignOp[] = [];
  const mockVars = (raw.variables ?? {}) as Record<string, unknown>;
  const libVars = { ...((lib.variables ?? {}) as Record<string, unknown>) };
  const renamed = new Map<string, string>();
  /** Свой токен макета → токен системы: такой же уже есть — он; нет — копия (при занятом имени — под новым). */
  const tokenFor = (name: string): string => {
    const have = renamed.get(name);
    if (have) return have;
    const value = mockVars[name];
    let to = name;
    for (let i = 2; to in libVars && JSON.stringify(libVars[to]) !== JSON.stringify(value); i++) to = `${name}-${i}`;
    if (!(to in libVars)) {
      libVars[to] = value;
      libOps.push({ op: 'var', name: to, value: structuredClone(value) });
    }
    renamed.set(name, to);
    return to;
  };
  const prefix = `${alias}:`;
  const copy = rewrite(
    structuredClone(node),
    (s, key) => {
      if (key === 'content' || key === 'name' || key === 'id') return s;
      if (key === 'ref') return s.startsWith(prefix) ? s.slice(prefix.length) : s;
      if (s.length < 2 || s[0] !== '$') return s;
      const name = s.slice(1);
      if (name.startsWith(prefix)) return `$${name.slice(prefix.length)}`;
      return name in mockVars ? `$${tokenFor(name)}` : s;
    },
    (a) => (a.startsWith(prefix) ? a.slice(prefix.length) : a),
  ) as RawNode;
  if (opts.rebase) {
    const rebase = opts.rebase;
    eachNode([copy], (n) => {
      const fills = Array.isArray(n.fill) ? n.fill : [n.fill];
      for (const f of fills)
        if (f && typeof f === 'object' && (f as { type?: unknown }).type === 'image') {
          const img = f as { url?: unknown };
          if (typeof img.url === 'string' && !/^[a-z]+:/i.test(img.url)) img.url = rebase(img.url);
        }
    });
  }

  // Свои id в системе: занятые там — заново.
  const taken = allIds(lib);
  const seen = new Set<string>();
  eachNode([copy], (n) => {
    if (!n.id || taken.has(n.id) || seen.has(n.id)) n.id = newId((id) => taken.has(id) || seen.has(id));
    seen.add(n.id);
  });
  copy.reusable = true;
  // В системе — справа от остальных её фреймов.
  let right = -80;
  for (const n of lib.children) right = Math.max(right, (num(n.x) ?? 0) + (num(n.width) ?? 0));
  const loose: Record<string, unknown> = {};
  for (const k of ['width', 'height'] as const) {
    if (num(copy[k]) !== null) continue;
    if (copy[k] !== undefined) loose[k] = copy[k];
    const v = opts.size?.[k === 'width' ? 'w' : 'h'];
    // Размера на холсте нет (агент) — «по родителю» у верхнего уровня не на что опереть: по содержимому.
    if (v !== undefined) copy[k] = Math.round(v);
    else if (copy[k] === 'fill_container') copy[k] = 'fit_content';
  }
  copy.x = right + 80;
  copy.y = 0;
  libOps.push({ op: 'insert', parent: null, node: copy });

  const ref = `${alias}:${copy.id}`;
  const inst: RawNode = { type: 'ref', id: node.id, ref, ...loose };
  for (const k of ['x', 'y', 'enabled', 'rotation'] as const) if (node[k] !== undefined) inst[k] = node[k];
  const mockOps: DesignOp[] = [
    { op: 'remove', path },
    { op: 'insert', parent, index, node: inst },
  ];
  // Был компонентом макета — его экземпляры теперь ссылаются на систему.
  if (node.reusable === true) for (const id of instancesOf(raw, path)) mockOps.push({ op: 'set', path: id, props: { ref } });
  return { libOps, mockOps, ref };
}
