// Список компонентов во вкладке «Система»: группы по префиксу имени и поиск.

/** Разделители группы в имени: «Icon tool · Чат», «Buttons/Primary» (как в Figma), «Card — тёмная». */
const SEPARATORS = [' · ', '/', ' — ', ' – '];

/** Префикс группы и короткое имя внутри неё; без разделителя — группы нет. */
export function splitName(name: string): { group: string | null; short: string } {
  let at = -1;
  let len = 0;
  for (const sep of SEPARATORS) {
    const i = name.indexOf(sep);
    if (i > 0 && (at < 0 || i < at)) {
      at = i;
      len = sep.length;
    }
  }
  const group = at > 0 ? name.slice(0, at).trim() : '';
  const short = at > 0 ? name.slice(at + len).trim() : '';
  return group && short ? { group, short } : { group: null, short: name };
}

export type ComponentEntry<T> = { kind: 'item'; item: T } | { kind: 'group'; name: string; items: { item: T; short: string }[] };

/**
 * Порядок как в файле: группа встаёт на место своего первого компонента. Группа — от двух компонентов с одним
 * префиксом; одиночный «Logo · тёмный» остаётся как есть, под своим полным именем.
 */
export function groupComponents<T extends { name: string }>(items: T[]): ComponentEntry<T>[] {
  const count = new Map<string, number>();
  for (const it of items) {
    const g = splitName(it.name).group;
    if (g) count.set(g, (count.get(g) ?? 0) + 1);
  }
  const out: ComponentEntry<T>[] = [];
  const groups = new Map<string, Extract<ComponentEntry<T>, { kind: 'group' }>>();
  for (const item of items) {
    const { group, short } = splitName(item.name);
    if (!group || (count.get(group) ?? 0) < 2) {
      out.push({ kind: 'item', item });
      continue;
    }
    let g = groups.get(group);
    if (!g) {
      g = { kind: 'group', name: group, items: [] };
      groups.set(group, g);
      out.push(g);
    }
    g.items.push({ item, short });
  }
  return out;
}

/** Поиск без учёта регистра и ё/е, по полному имени: «орф» найдёт «Icon tool · Орфография». */
export function matchesQuery(name: string, query: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
  const q = norm(query.trim());
  return !q || norm(name).includes(q);
}
