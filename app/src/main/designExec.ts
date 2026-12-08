// design_execute: агент пишет короткий скрипт на JavaScript, и тот за один вызов читает макет, отбирает нужное,
// правит и просит проверку со скриншотом. Раньше то же занимало десятки вызовов отдельных инструментов, а каждый
// вызов — это весь контекст агента заново. Подход подсмотрен у Pencil (pen.dev, инструмент execute).
//
// Скрипт выполняется в песочнице node:vm с ограничением по времени и видит только API ниже. Все правки скрипта —
// одна пачка: упал скрипт — откатываются все, прошёл — это одна правка в истории и один ⌘Z.
// Правки идут сразу в макет (Get видит сделанное раньше в том же скрипте) через OpApplier: индекс узлов правится на
// месте, а не строится заново на каждую вставку, — на макете в десятки тысяч узлов это и делает скрипт быстрым.
import vm from 'node:vm';
import { makeComponentOps } from '../../../design/src/components';
import { prepareDocument } from '../../../design/src/document';
import type { TextMeasurer } from '../../../design/src/host';
import { layoutDocument } from '../../../design/src/layout';
import { styleDigest } from '../../../design/src/inspect';
import { newId, OpApplier, OpError, type DesignOp, type RawNode, type RawPen } from '../../../design/src/ops';
import { findRepeats, replaceWithInstanceOps } from '../../../design/src/repeats';
import type { PenNode } from '../../../design/src/types';

type Json = Record<string, unknown>;

export interface ExecResult {
  ok: boolean;
  /** Текст ответа агенту: что сделано, Print, имена созданных узлов — или ошибка со строкой. */
  text: string;
  /** Правки скрипта (уже применены к raw); пусто — макет не менялся. */
  applied: DesignOp[];
  inverse: DesignOp[];
  /** Отложенное на после записи: скриншоты и проверка раскладки. */
  shots: string[];
  checks: string[];
}

/** Сколько знаков вывода Print отдавать агенту: больше — обрезаем с подсказкой печатать короче. */
const PRINT_LIMIT = 8_000;

/**
 * Текст для c.bounds — на глаз: холста в главном процессе нет. Рамки фреймов и картинок точные; размер того,
 * что подстраивается под текст (fit_content), — приблизительный. Точно — Check.
 */
const roughText: TextMeasurer = {
  width: (font, ls, t) => t.length * (Number(/([\d.]+)px/.exec(font)?.[1] ?? 14) * 0.55 + ls),
  metrics: (font) => {
    const px = Number(/([\d.]+)px/.exec(font)?.[1] ?? 14);
    return { asc: px * 0.8, desc: px * 0.2 };
  },
};

/** Адрес узла раскладки как у операций: внутри экземпляра — «экземпляр/узел» (как pathOf в designCheck). */
function layoutPath(n: PenNode): string {
  const chain: PenNode[] = [];
  for (let p: PenNode | null = n; p; p = p.$.parent) chain.unshift(p);
  const inst = chain.findIndex((p) => p.$.component);
  if (inst < 0 || chain[inst] === n) return n.id ?? '';
  return chain
    .slice(inst)
    .map((p) => p.id)
    .join('/');
}
/** Сколько секунд может идти скрипт. */
const TIMEOUT_MS = 15_000;

/** API текущего вызова по сессии: мост песочницы зовёт функции отсюда. */
const current = new Map<string, Record<string, (...args: unknown[]) => unknown>>();

/** Функции API, видимые скрипту (Get — своя обёртка с обходом внутри песочницы). */
const API = [
  'Print',
  'Insert',
  'Copy',
  'Update',
  'Replace',
  'Move',
  'Delete',
  'GetVariables',
  'SetVariables',
  'MakeComponent',
  'Repeats',
  'ToInstances',
  'Style',
  'FindEmptySpace',
  'TakeScreenshot',
  'Check',
];

/**
 * Песочница сессии. Граница — только строки: скрипт зовёт мост с JSON и получает JSON, а объекты строит своей
 * средой. Объект из среды приложения (функция, узел, ошибка) дал бы скрипту её Function через .constructor —
 * и выход из песочницы мимо ограничений агента. Обход Get с visitor идёт здесь же, внутри, по списку узлов.
 */
const BOOT = `(function (bridge) {
  'use strict';
  const enc = (args) => JSON.stringify(args.map((a) => (a === undefined ? { $u: 1 } : a)));
  const call = (name, args) => {
    const r = JSON.parse(bridge(name, enc(args)));
    if (r.e !== undefined) throw new Error(r.e);
    return r.v;
  };
  for (const n of ${JSON.stringify(API)}) globalThis[n] = (...args) => call(n, args);
  const walk = (list, fn) => {
    const res = [];
    const ctxs = new Array(list.length);
    for (let k = 0; k < list.length; ) {
      const it = list[k];
      let skip = false;
      const c = { node: it.n, depth: it.d, index: it.i, screen: it.s, parent: it.p >= 0 ? ctxs[it.p] : undefined, skipChildren() { skip = true; }, get bounds() { return call('$bounds', [it.n.id]); } };
      ctxs[k] = c;
      const r = fn(it.n, c);
      if (r !== undefined) res.push(r);
      k = skip ? it.e : k + 1;
    }
    return res;
  };
  globalThis.Get = (x, y, z) => {
    if (typeof x === 'function') {
      const { path, ...rest } = y || {};
      return walk(call('$walk', [path === undefined ? null : path, rest]), x);
    }
    if (typeof y === 'function') return walk(call('$walk', [x, z || {}]), y);
    return call('Get', [x, typeof y === 'number' ? { depth: y } : y || {}]);
  };
})`;

/** Глобальные переменные скриптов сессии: `x = Insert(...)` доступен в следующем вызове. */
const contexts = new Map<string, vm.Context>();
function contextFor(session: string): vm.Context {
  let c = contexts.get(session);
  if (!c) {
    c = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
    const bridge = (name: string, json: string): string => {
      const fn = current.get(session)?.[name];
      if (!fn) return JSON.stringify({ e: `Нет функции ${name}` });
      try {
        const args = (JSON.parse(json) as unknown[]).map((v) =>
          v && typeof v === 'object' && (v as { $u?: number }).$u === 1 && Object.keys(v).length === 1 ? undefined : v,
        );
        const v = fn(...args);
        return JSON.stringify(v === undefined ? {} : { v });
      } catch (e) {
        return JSON.stringify({ e: e instanceof Error ? e.message : String(e) });
      }
    };
    (new vm.Script(BOOT).runInContext(c) as (b: typeof bridge) => void)(bridge);
    contexts.set(session, c);
    if (contexts.size > 50) contexts.delete(contexts.keys().next().value!);
  }
  return c;
}

/** Строка скрипта, где упало: по стеку vm. */
function lineOf(e: unknown, file: string): number | null {
  const m = new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:(\\d+)`).exec(
    String((e as { stack?: unknown } | null)?.stack ?? ''),
  );
  return m ? Number(m[1]) : null;
}

const val = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/**
 * Выполнить скрипт над макетом. raw меняется на месте (при ошибке — откатывается). readonly — только чтение.
 */
export function runScript(o: { raw: RawPen; code: string; session: string; readonly?: boolean }): ExecResult {
  const { raw } = o;
  const a = new OpApplier(raw);
  const out: string[] = [];
  let outLen = 0;
  let cut = false;
  const created: { name: string; id: string }[] = [];
  const shots: string[] = [];
  const checks: string[] = [];
  const warnings: string[] = [];

  // Раскладка для c.bounds: считается при первом вопросе (~0,2 с на 50 тыс. узлов) и заново после правок.
  let laid: Map<string, PenNode> | null = null;
  const write = (op: DesignOp): DesignOp => {
    if (o.readonly) throw new OpError('Макет здесь только для чтения: правят его в сессии «Дизайн»');
    laid = null;
    return a.apply(op);
  };
  const target = (p: unknown, what: string): string => {
    if (typeof p !== 'string' || !p)
      throw new OpError(`${what}: нужен id узла строкой${p && typeof p === 'object' ? ' (передай .id, а не сам узел)' : ''}`);
    return p;
  };
  const parentOf = (p: unknown): string | null => (p === null || p === undefined || p === 'root' ? null : target(p, 'Родитель'));
  /** Узел по id или пути внутри экземпляра «экземпляр/узел»: для пути — узел мастера с переопределениями. */
  const resolve = (path: string): RawNode => {
    const [head, ...sub] = path.split('/');
    const w = a.where(head);
    if (!w) throw new OpError(`Нет узла ${head}`);
    if (!sub.length) return w.node;
    let cur: RawNode = w.node;
    for (let i = 0; i < sub.length; i++) {
      const master: RawNode | undefined = cur.type === 'ref' ? a.where(String(cur.ref))?.node : cur;
      const next = master?.children?.find((c) => c.id === sub[i]);
      if (!next) throw new OpError(`Внутри ${sub.slice(0, i).length ? sub.slice(0, i).join('/') : head} нет узла ${sub[i]}`);
      cur = next;
    }
    const over = ((w.node.descendants as Record<string, Record<string, unknown>> | undefined)?.[sub.join('/')] ?? {}) as Record<
      string,
      unknown
    >;
    return { ...cur, ...over, id: path };
  };
  /** Копия узла для чтения: depth — сколько уровней детей (0 — без детей, их число в «…N»). */
  const snapshot = (n: RawNode, depth: number): RawNode => {
    const { children, ...rest } = n;
    const c = structuredClone(rest) as RawNode;
    if (Array.isArray(children))
      c.children = depth > 0 ? children.map((x) => snapshot(x, depth - 1)) : (`…${children.length}` as unknown as RawNode[]);
    return c;
  };
  /** Имена созданных узлов — агенту в ответ, чтобы ссылаться на них дальше. */
  const remember = (n: RawNode, deep: boolean) => {
    if (n.id && typeof n.name === 'string' && created.length < 60) created.push({ name: n.name, id: n.id });
    if (deep) n.children?.forEach((c) => remember(c, true));
  };

  /**
   * Узлы поддерева по порядку обхода — для Get с visitor: сам обход идёт внутри песочницы по этому списку.
   * n — узел для чтения (дети — их id), d — глубина, i — место среди соседей, s — экран, p — номер родителя,
   * e — номер первого узла после поддерева (для skipChildren).
   */
  type Item = { n: RawNode; d: number; i: number; s: string | null; p: number; e: number };
  const flat = (roots: { n: RawNode; screen: string | null }[], opts: Json): Item[] => {
    const res: Item[] = [];
    const deep = Boolean(opts.resolveInstances);
    const walk = (n: RawNode, d: number, i: number, s: string | null, p: number, path: string, base: string) => {
      const kids = n.type === 'ref' ? (deep ? (a.where(String(n.ref))?.node.children ?? []) : []) : (n.children ?? []);
      const inside = path.includes('/') || n.type === 'ref';
      const { children: _c, ...rest } = n;
      void _c;
      const view: RawNode = { ...rest, id: path };
      if (Array.isArray(n.children) || kids.length)
        view.children = kids.map((k) => (inside ? `${path}/${k.id}` : String(k.id))) as unknown as RawNode[];
      const me = res.length;
      res.push({ n: view, d, i, s, p, e: 0 });
      const over = (n.type === 'ref' ? n.descendants : undefined) as Record<string, Record<string, unknown>> | undefined;
      const root = n.type === 'ref' && !path.includes('/') ? path : base;
      kids.forEach((k, j) => {
        const sub = inside ? `${path}/${k.id}` : String(k.id);
        const rel = root ? sub.slice(root.length + 1) : '';
        const o =
          over?.[k.id!] ??
          (root ? (a.where(root)?.node.descendants as Record<string, Record<string, unknown>> | undefined)?.[rel] : undefined);
        walk(o ? { ...k, ...o } : k, d + 1, j, s, me, sub, root);
      });
      res[me].e = res.length;
    };
    // Экран — фрейм верхнего уровня; у самого фрейма верхнего уровня — он сам.
    for (const r of roots) walk(r.n, 0, 0, r.screen ?? String(r.n.id), -1, String(r.n.id), '');
    return res;
  };

  /** Незнакомый параметр — ошибка, а не тихий обход всего макета: такой промах стоил вызова и тысяч знаков вывода. */
  const known = (opts: Json, keys: string[], how: string) => {
    const bad = Object.keys(opts ?? {}).filter((k) => !keys.includes(k));
    if (bad.length) throw new OpError(`Get: нет параметра ${bad.join(', ')} — ${how}`);
  };

  const api = {
    /** Печать в ответ: строки как есть, остальное — JSON. */
    Print: (...args: unknown[]) => {
      if (cut) return;
      const line = args.map(val).join(' ');
      outLen += line.length + 1;
      if (outLen > PRINT_LIMIT) {
        cut = true;
        out.push(`… вывод обрезан на ${PRINT_LIMIT} знаках — печатай короче: одна строка на узел, только нужные поля`);
      } else out.push(line);
    },
    /** c.bounds в обходе: место на холсте и размер узла после раскладки; null — узел не нарисован. */
    $bounds: (path: unknown) => {
      if (!laid) {
        const doc = prepareDocument(raw as unknown as Parameters<typeof prepareDocument>[0]);
        layoutDocument(doc, { measurer: roughText });
        const map = new Map<string, PenNode>();
        const add = (n: PenNode) => {
          const k = layoutPath(n);
          if (k && !map.has(k)) map.set(k, n);
          for (const c of n.children ?? []) add(c);
        };
        for (const n of doc.children) add(n);
        laid = map;
      }
      const n = laid.get(String(path));
      if (!n) return null;
      const r = (v: number) => Math.round(v * 10) / 10;
      return { x: r(n.$.ax), y: r(n.$.ay), width: r(n.$.w), height: r(n.$.h) };
    },
    /** Обход для Get с visitor: весь макет (path null) или поддерево. */
    $walk: (path: unknown, opts: Json = {}) => {
      known(opts, ['resolveInstances'], 'Get с visitor: Get(path, (n, c) => …, {resolveInstances}) или Get((n, c) => …, {path})');
      // Страница (формат 2.26) для обхода прозрачна: глубина 0 и c.screen — экраны на ней, как в файле без страниц.
      const screens = (list: RawNode[]) => list.flatMap((n) => (n.type === 'page' ? (n.children ?? []) : [n]));
      if (path === null || path === undefined)
        return flat(
          screens(raw.children).map((n) => ({ n, screen: null })),
          opts,
        );
      const p = target(path, 'Get');
      const n = p.includes('/') ? resolve(p) : a.where(p)?.node;
      if (!n) throw new OpError(`Нет узла ${p}`);
      if (n.type === 'page')
        return flat(
          (n.children ?? []).map((k) => ({ n: k, screen: null })),
          opts,
        );
      let screen: string | null = null;
      for (let q = a.where(p.split('/')[0])?.parent ?? null; q; q = a.where(q)?.parent ?? null) {
        if (a.where(q)?.node.type === 'page') break;
        screen = q;
      }
      return flat([{ n: p.includes('/') ? n : { ...n, id: p }, screen }], opts);
    },
    /** Узел с детьми до depth (по умолчанию 2; глубже — «…N»). */
    Get: (path: unknown, opts: Json = {}) => (
      known(opts, ['depth'], 'Get(path, {depth}) или Get(path, depth)'),
      snapshot(resolve(target(path, 'Get')), typeof opts.depth === 'number' ? opts.depth : 2)
    ),
    Insert: (parent: unknown, node: RawNode): string => {
      if (!node || typeof node !== 'object' || typeof node.type !== 'string') throw new OpError('Insert: узел — объект с type');
      const f = write({ op: 'insert', parent: parentOf(parent), node: structuredClone(node) }) as Extract<DesignOp, { op: 'insert' }>;
      remember(f.node, true);
      return f.node.id!;
    },
    /**
     * Copy(path, parent?, over?) — копия узла: новые id, правки корня и потомков сразу (over.descendants по id или
     * уникальному имени в образце). Копия компонента — его экземпляр. Без parent — рядом с образцом.
     */
    Copy: (path: unknown, parent?: unknown, over: Json = {}): string => {
      const id = target(path, 'Copy');
      const w = a.where(id);
      if (!w) throw new OpError(`Нет узла ${id}`);
      const { descendants, ...props } = over;
      const to = parent === undefined ? w.parent : parentOf(parent);
      const index = parent === undefined ? w.owner.indexOf(w.node) + 1 : undefined;
      let node: RawNode;
      if (w.node.reusable) {
        node = { type: 'ref', ref: id, ...(descendants ? { descendants } : {}), ...props };
      } else {
        // Ключи descendants — id образца или уникальное имя внутри него.
        const byName = new Map<string, string | null>();
        const index_ = (n: RawNode) => {
          if (typeof n.name === 'string') byName.set(n.name, byName.has(n.name) ? null : n.id!);
          n.children?.forEach(index_);
        };
        index_(w.node);
        const changes = new Map<string, Record<string, unknown>>();
        for (const [k, v] of Object.entries((descendants ?? {}) as Record<string, Record<string, unknown>>)) {
          const sid = byName.get(k) ?? k;
          if (byName.get(k) === null) throw new OpError(`Copy: имя «${k}» в образце не одно — укажи id`);
          changes.set(sid, v);
        }
        const seen = new Set<string>();
        const used = new Set<string>();
        const copy = (n: RawNode): RawNode => {
          const { children, ...rest } = n;
          const c = structuredClone(rest) as RawNode;
          delete c.reusable;
          const ch = n.id ? changes.get(n.id) : undefined;
          if (ch) {
            used.add(n.id!);
            for (const [k, v] of Object.entries(ch))
              if (v === null) delete c[k];
              else c[k] = structuredClone(v);
          }
          c.id = newId((x) => a.has(x) || seen.has(x));
          seen.add(c.id);
          if (Array.isArray(children)) c.children = children.map(copy);
          return c;
        };
        node = copy(w.node);
        const missing = [...changes.keys()].filter((k) => !used.has(k));
        if (missing.length) throw new OpError(`Copy: в образце ${id} нет узлов ${missing.join(', ')}`);
        Object.assign(node, props);
      }
      if (to === null && props.x === undefined) {
        const p = api.FindEmptySpace({ width: num(w.node.width), height: num(w.node.height) }, id);
        node.x = p.x;
        node.y = p.y;
      }
      const f = write({ op: 'insert', parent: to, index, node }) as Extract<DesignOp, { op: 'insert' }>;
      remember(f.node, false);
      return f.node.id!;
    },
    Update: (path: unknown, props: Json) => {
      write({ op: 'set', path: target(path, 'Update'), props: props ?? {} });
    },
    Replace: (path: unknown, node: RawNode): string => {
      const id = target(path, 'Replace');
      if (id.includes('/')) throw new OpError('Replace внутри экземпляра нельзя: меняй свойства Update, прятать — enabled:false');
      const w = a.where(id);
      if (!w) throw new OpError(`Нет узла ${id}`);
      const index = w.owner.indexOf(w.node);
      write({ op: 'remove', path: id });
      const f = write({ op: 'insert', parent: w.parent, index, node: structuredClone(node) }) as Extract<DesignOp, { op: 'insert' }>;
      remember(f.node, true);
      return f.node.id!;
    },
    Move: (path: unknown, parent: unknown, index?: number) => {
      write({ op: 'move', path: target(path, 'Move'), parent: parentOf(parent), index });
    },
    Delete: (path: unknown) => {
      write({ op: 'remove', path: target(path, 'Delete') });
    },
    GetVariables: () => structuredClone({ variables: raw.variables ?? {}, themes: (raw.themes as unknown) ?? {} }),
    SetVariables: (vars: Record<string, unknown>) => {
      for (const [name, v] of Object.entries(vars ?? {})) {
        if (name.startsWith('$')) throw new OpError(`Имя токена без $: ${name}`);
        if (v !== null && (typeof v !== 'object' || !('type' in (v as Json)) || !('value' in (v as Json))))
          throw new OpError(`Токен ${name}: нужен объект {type, value}`);
        write({ op: 'var', name, value: v });
      }
    },
    /** Сделать узел компонентом. */
    MakeComponent: (path: unknown) => {
      for (const op of makeComponentOps(raw, target(path, 'MakeComponent'))) write(op);
    },
    /** Повторяющиеся блоки: [{name, nodes, copies: [id]}]; {of: id} — все копии одного блока. */
    Repeats: (opts: Json = {}) => {
      if (opts.of) {
        const g = findRepeats(raw, { minCopies: 2, limit: 100_000, nested: true }).find((x) => x.copies.some((c) => c.id === opts.of));
        return g ? { name: g.name, nodes: g.nodes, copies: g.copies.map((c) => c.id) } : null;
      }
      return findRepeats(raw, {
        minCopies: typeof opts.minCopies === 'number' ? opts.minCopies : undefined,
        limit: typeof opts.limit === 'number' ? opts.limit : undefined,
      }).map((g) => ({ name: g.name, nodes: g.nodes, copies: g.copies.map((c) => c.id) }));
    },
    /** Заменить копии блока экземплярами компонента: {done: [id], failed: {id: причина}}. */
    ToInstances: (component: unknown, paths: unknown[]) => {
      const comp = target(component, 'ToInstances');
      const done: string[] = [];
      const failed: Record<string, string> = {};
      for (const p of (paths ?? []).map(String)) {
        try {
          for (const op of replaceWithInstanceOps(raw, p, comp)) write(op);
          done.push(p);
        } catch (e) {
          if (!(e instanceof OpError)) throw e;
          failed[p] = e.message;
        }
      }
      return { done, failed };
    },
    /** Сводка стиля узла: шрифты, цвета, скругления, отступы, компоненты. */
    Style: (path: unknown) => {
      const n = a.where(target(path, 'Style'))?.node;
      if (!n) throw new OpError(`Нет узла ${String(path)}`);
      return styleDigest(n);
    },
    /** Свободное место верхнего уровня: правее near (фрейма верхнего уровня) или правее всего макета. */
    FindEmptySpace: (size: { width?: number; height?: number; padding?: number }, near?: unknown) => {
      const pad = size?.padding ?? 100;
      const w = size?.width ?? 400;
      const h = size?.height ?? 800;
      const rects = raw.children
        .filter((n) => n.enabled !== false)
        .map((n) => ({ x: num(n.x), y: num(n.y), w: num(n.width), h: num(n.height) }));
      const from = near ? a.where(target(near, 'FindEmptySpace'))?.node : undefined;
      let x = from ? num(from.x) + num(from.width) + pad : Math.max(0, ...rects.map((r) => r.x + r.w)) + pad;
      const y = from ? num(from.y) : 0;
      for (let moved = true; moved;) {
        moved = false;
        for (const r of rects)
          if (x < r.x + r.w + pad && x + w + pad > r.x && y < r.y + r.h + pad && y + h + pad > r.y) {
            x = r.x + r.w + pad;
            moved = true;
          }
      }
      return { x: Math.round(x), y: Math.round(y) };
    },
    /** Скриншот узлов — после записи правок, в ответ картинками (до 4 за вызов). */
    TakeScreenshot: (ids: unknown[]) => {
      for (const id of ids ?? []) if (shots.length < 4) shots.push(target(id, 'TakeScreenshot'));
    },
    /** Проверка раскладки после записи: размеры, обрезанное, вылезшее за родителя, текст не влез (до 6 узлов). */
    Check: (ids: unknown[]) => {
      for (const id of ids ?? []) if (checks.length < 6) checks.push(target(id, 'Check'));
    },
  };

  const ctx = contextFor(o.session);
  current.set(o.session, api as unknown as Record<string, (...args: unknown[]) => unknown>);
  // Своя область на каждый вызов: const/let — локальные (повтор имени в следующем вызове не ломает), а
  // присваивание без объявления (x = Insert(...)) — глобальное и переживает вызов.
  const file = `design-script-${o.session.slice(0, 8)}.js`;
  const wrapped = `(function(){${o.code}\n})()`;
  try {
    new vm.Script(wrapped, { filename: file }).runInContext(ctx, { timeout: TIMEOUT_MS });
  } catch (e) {
    a.rollback();
    const line = lineOf(e, file);
    const src = line ? o.code.split('\n')[line - 1]?.trim().slice(0, 160) : '';
    const msg = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
    const timeout = /Script execution timed out/.test(msg);
    return {
      ok: false,
      text: `${timeout ? `Скрипт шёл дольше ${TIMEOUT_MS / 1000} с и остановлен` : `Ошибка: ${msg}`}${line ? `\nСтрока ${line}: ${src}` : ''}\nВсе правки этого вызова откачены.`,
      applied: [],
      inverse: [],
      shots: [],
      checks: [],
    };
  } finally {
    current.delete(o.session);
  }
  const head = a.applied.length ? `Готово: правок ${a.applied.length}.` : 'Макет не менялся.';
  const lines = [head];
  if (created.length) lines.push(`Созданы: ${created.map((c) => `${c.name} → ${c.id}`).join(', ')}`);
  if (warnings.length) lines.push(...warnings);
  if (out.length) lines.push(out.join('\n'));
  return { ok: true, text: lines.join('\n'), applied: [...a.applied], inverse: [...a.inverse], shots, checks };
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Неудачные скрипты по editId — чтобы чинить правкой «найти → заменить», а не присылать скрипт заново. */
const failed = new Map<string, string>();
export function rememberFailed(code: string): string {
  const id = Math.random().toString(36).slice(2, 8);
  failed.set(id, code);
  if (failed.size > 40) failed.delete(failed.keys().next().value!);
  return id;
}
export function patchFailed(id: string, edits: { find: string; replace: string; all?: boolean }[]): string {
  let code = failed.get(id);
  if (code === undefined) throw new OpError(`Нет упавшего скрипта ${id}: пришли скрипт целиком в input`);
  for (const e of edits) {
    const count = code.split(e.find).length - 1;
    if (!count) throw new OpError(`В скрипте ${id} нет текста: ${e.find.slice(0, 80)}`);
    if (count > 1 && !e.all)
      throw new OpError(`Текст встречается ${count} раз — уточни find или поставь all: true: ${e.find.slice(0, 80)}`);
    code = e.all ? code.split(e.find).join(e.replace) : code.replace(e.find, () => e.replace);
  }
  return code;
}
export function updateFailed(id: string, code: string) {
  failed.set(id, code);
}
