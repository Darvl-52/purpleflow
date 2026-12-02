// Страницы .pen. С Pencil 2.26 корень файла — страницы ({ type: 'page', children: [фреймы] }), до того — сразу фреймы.
// Внутри движка модель одна: children корня — фреймы верхнего уровня всех страниц подряд, а какие страницы были и
// какой фрейм на какой — в $pages. Запись (stringifyPen) собирает страницы обратно, так что файл остаётся в своём формате.
// Формат определяется по узлам type: 'page' в корне, а не по version: следующая версия формата этого не сломает.

/** Страница: её свойства без детей и id фреймов, которые на ней лежали при чтении. */
export interface PenPage {
  id: string;
  name?: string;
  /** Остальные свойства узла страницы — чтобы записать её как была. */
  props: Record<string, unknown>;
  frames: string[];
}

type Node = { id?: string; type?: string; children?: Node[]; [k: string]: unknown };
type Root = { children?: Node[]; $pages?: PenPage[]; [k: string]: unknown };

export const isPage = (n: unknown): boolean => !!n && typeof n === 'object' && (n as Node).type === 'page';

/**
 * Привести прочитанный файл к единой модели (на месте): страницы корня — в $pages, их фреймы — в children.
 * Файл без страниц не меняется ($pages нет). Повторный вызов ничего не делает.
 */
export function normalizePen<T extends object>(raw: T): T {
  const r = raw as Root;
  if (!Array.isArray(r.children) || !r.children.some(isPage)) return raw;
  const pages: PenPage[] = [];
  const frames: Node[] = [];
  let loose: PenPage | null = null;
  for (const n of r.children) {
    if (isPage(n)) {
      const { children, type: _t, id, name, ...props } = n;
      const kids = Array.isArray(children) ? children : [];
      pages.push({
        id: String(id ?? `page-${pages.length + 1}`),
        name: typeof name === 'string' ? name : undefined,
        props,
        frames: kids.map((k) => k?.id).filter((x): x is string => typeof x === 'string'),
      });
      frames.push(...kids);
    } else {
      // Фрейм прямо в корне рядом со страницами — на предыдущую страницу (или на первую).
      const page = pages[pages.length - 1] ?? (loose ??= { id: 'page', props: {}, frames: [] });
      if (n?.id) page.frames.push(n.id);
      frames.push(n);
    }
  }
  if (loose) pages.unshift(loose);
  r.children = frames;
  Object.assign(r, { $pages: pages });
  return raw;
}

/** Страницы документа; у файла без страниц — одна неявная со всеми фреймами (id ''). */
export function pagesOf(raw: {
  children?: readonly { id?: string }[];
  $pages?: PenPage[];
}): { id: string; name: string; frames: string[] }[] {
  const all = (raw.children ?? []).map((n) => n?.id).filter((x): x is string => typeof x === 'string');
  const list = raw.$pages;
  if (!list?.length) return [{ id: '', name: 'Страница 1', frames: all }];
  const groups = group(raw.children ?? [], list);
  return list.map((p, i) => ({
    id: p.id,
    name: p.name ?? `Страница ${i + 1}`,
    frames: groups[i].map((n) => n.id).filter((x): x is string => typeof x === 'string'),
  }));
}

/** Фреймы по страницам. Новый фрейм (его нет в списках) — на страницу фрейма перед ним, в начале — на первую. */
function group<N extends { id?: string }>(frames: readonly N[], pages: PenPage[]): N[][] {
  const of = new Map<string, number>();
  pages.forEach((p, i) => p.frames.forEach((id) => of.has(id) || of.set(id, i)));
  const out = pages.map(() => [] as N[]);
  let cur = 0;
  for (const n of frames) {
    const i = n?.id !== undefined ? of.get(n.id) : undefined;
    if (i !== undefined) cur = i;
    out[cur].push(n);
  }
  return out;
}

/** Обратно к формату файла: со страницами — если их читали, иначе как есть. $pages в файл не попадает. */
export function denormalizePen<T extends object>(raw: T): T {
  const r = raw as Root;
  const { $pages, ...rest } = r;
  if (!$pages?.length) return ('$pages' in r ? rest : raw) as T;
  const groups = group(r.children ?? [], $pages);
  // Порядок ключей узла страницы — как у Pencil: type, id, name, остальное, children.
  rest.children = $pages.map(
    (p, i) => ({ type: 'page', id: p.id, ...(p.name !== undefined ? { name: p.name } : {}), ...p.props, children: groups[i] }) as Node,
  );
  return rest as T;
}

type Doc = { children: { id?: string; $: { parent: unknown } }[]; pages?: { id: string; name: string; frames: string[] }[] };

/** Страница, на которой лежит фрейм верхнего уровня с этим id; у документа без страниц — ''. */
export function pageOfFrame(doc: Pick<Doc, 'pages'>, frameId: string | undefined): string {
  if (!doc.pages?.length) return '';
  return doc.pages.find((p) => frameId !== undefined && p.frames.includes(frameId))?.id ?? doc.pages[0].id;
}

/**
 * Документ глазами одной страницы: только её фреймы. На разных страницах фреймы стоят в одних координатах —
 * рисовать, считать границы и попадания можно только в пределах страницы. Без страниц — документ как есть.
 */
export function pageView<D extends Doc>(doc: D, pageId: string): D {
  if (!doc.pages || doc.pages.length < 2) return doc;
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  const ids = new Set(page.frames);
  return { ...doc, children: doc.children.filter((n) => n.id !== undefined && ids.has(n.id)) };
}

/** Страница узла (по его фрейму верхнего уровня). */
export function pageOfNode(doc: Doc, n: { id?: string; $: { parent: unknown } } | null): string {
  let r = n;
  while (r?.$.parent) r = r.$.parent as typeof r;
  return pageOfFrame(doc, r?.id);
}
