// Проверка раскладки для агента (Check в design_execute): по уже посчитанной раскладке — размеры и что сломано.
// Скриншот на каждую проверку дорог, а обрезанное, вылезшее и схлопнувшееся видно и так, по числам.
import type { PenNode } from '@purpleflow/design';

/** Адрес узла как у операций: внутри экземпляра — «экземпляр/узел» (как pathOf в designDoc, без его холста). */
function pathOf(n: PenNode): string {
  const chain: PenNode[] = [];
  for (let p: PenNode | null = n; p; p = p.$.parent) chain.unshift(p);
  const inst = chain.findIndex((p) => p.$.component);
  if (inst < 0 || chain[inst] === n) return n.id ?? '';
  return chain
    .slice(inst)
    .map((p) => p.id)
    .join('/');
}

const r = (v: number) => Math.round(v);
const box = (n: PenNode) => `${r(n.$.x)},${r(n.$.y)} ${r(n.$.w)}×${r(n.$.h)}`;
const label = (n: PenNode) => `${pathOf(n)}${n.name ? ` «${n.name}»` : ''}`;

/** Что не так с раскладкой поддерева: одна строка на узел, не больше max; сверху — размер узла и его детей. */
export function layoutReport(root: PenNode, max = 30): string {
  const problems: string[] = [];
  let more = 0;
  const flag = (n: PenNode, what: string) => {
    if (problems.length < max) problems.push(`- ${label(n)} ${box(n)}: ${what}`);
    else more++;
  };
  const walk = (n: PenNode) => {
    if (n.enabled === false) return;
    const p = n.$.parent;
    // У схлопнувшегося родителя дети вылезают все — это одна проблема, его, а не каждого ребёнка.
    if (p && n !== root && p.$.w >= 1 && p.$.h >= 1) {
      const { x, y, w, h } = n.$;
      const pw = p.$.w;
      const ph = p.$.h;
      const out = x < -0.5 || y < -0.5 || x + w > pw + 0.5 || y + h > ph + 0.5;
      const gone = x >= pw || y >= ph || x + w <= 0 || y + h <= 0;
      const inFlow = (p.layout ?? (p.type === 'frame' ? 'horizontal' : 'none')) !== 'none' && n.layoutPosition !== 'absolute';
      if (out && p.clip) flag(n, gone ? `целиком обрезан родителем «${p.name ?? p.id}»` : `частично обрезан родителем «${p.name ?? p.id}»`);
      else if (out && inFlow) flag(n, `вылезает за родителя «${p.name ?? p.id}» (${r(pw)}×${r(ph)})`);
    }
    const collapsed = (n.type === 'frame' && (n.children?.length ?? 0) > 0) || (n.type === 'text' && Boolean(n.content));
    if (collapsed && (n.$.w < 1 || n.$.h < 1)) flag(n, 'нулевой размер — схлопнулся (fill_container в fit_content-родителе?)');
    if (n.type === 'text' && n.$.lines?.length) {
      const lh = n.$.lh ?? n.$.fs ?? 0;
      if (n.textGrowth === 'fixed-width-height' && n.$.lines.length * lh > n.$.h + 1)
        flag(n, `текст не влезает по высоте: ${n.$.lines.length} строк`);
      const widest = Math.max(0, ...(n.$.lineW ?? []));
      if (n.textGrowth && n.textGrowth !== 'auto' && widest > n.$.w + 1) flag(n, `строка шире блока (${r(widest)} > ${r(n.$.w)})`);
    }
    n.children?.forEach(walk);
  };
  walk(root);
  const kids = (root.children ?? []).filter((c) => c.enabled !== false);
  const lines = [
    `${label(root)} ${r(root.$.w)}×${r(root.$.h)}${problems.length ? ` — проблем: ${problems.length + more}` : ' — без проблем'}`,
  ];
  if (kids.length)
    lines.push(
      `Дети: ${kids
        .slice(0, 20)
        .map((c) => `${c.id}${c.name ? ` «${c.name}»` : ''} ${box(c)}`)
        .join('; ')}${kids.length > 20 ? ` …+${kids.length - 20}` : ''}`,
    );
  lines.push(...problems);
  if (more) lines.push(`…и ещё ${more}`);
  return lines.join('\n');
}
