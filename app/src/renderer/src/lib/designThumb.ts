// Превью компонента на вкладке «Система». Раньше каждое превью клонировало весь макет и собирало документ из всех
// его экранов: на макете в 28 МБ и 400 экранов это сотни МБ на одно превью, а правка агента перерисовывала все
// превью разом — окно падало по памяти. Теперь превью рисуется из маленького документа: компонент и те
// компоненты, на которые он ссылается.
import type { RawNode, RawPen } from '@purpleflow/design';

function find(list: RawNode[], id: string): RawNode | undefined {
  for (const n of list) {
    if (n.id === id) return n;
    const inner = n.children && find(n.children, id);
    if (inner) return inner;
  }
}

/** Свои компоненты, на которые ссылаются экземпляры внутри узла (без «alias:id» — это общая система). */
function refsOf(n: RawNode, out: Set<string>) {
  if (n.type === 'ref' && typeof n.ref === 'string' && !n.ref.includes(':')) out.add(n.ref);
  n.children?.forEach((c) => refsOf(c, out));
}

/**
 * Документ для превью компонента id: сам компонент — последним, верхним уровнем, размером как на холсте
 * (w×h); компоненты, на которые он ссылается (и дальше по цепочке), — тоже верхним уровнем, но далеко над ним,
 * чтобы не попасть в кадр. Токены, темы и прочее из файла — как есть. Нет такого узла — null.
 */
export function thumbSource(src: RawPen, id: string, size: { w: number; h: number }): RawPen | null {
  const found = find(src.children, id);
  if (!found) return null;
  const need = new Set<string>();
  refsOf(found, need);
  const deps: RawNode[] = [];
  const seen = new Set<string>([id]);
  for (const ref of need) {
    if (seen.has(ref)) continue;
    seen.add(ref);
    const m = find(src.children, ref);
    if (!m) continue;
    refsOf(m, need);
    deps.push({ ...m, y: -100_000 - deps.length * 10_000 });
  }
  const alone: RawNode = { ...found, x: 0, y: 0, width: size.w, height: size.h };
  delete alone.layoutPosition;
  return { ...src, children: [...deps, alone] };
}
