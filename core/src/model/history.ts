// Папки и закреплённые записи истории в боковой панели. Ключ записи — «chat:<id>» или «run:<id>».

export interface HistoryFolder {
  id: string;
  name: string;
  /** Свёрнута в боковой панели. */
  collapsed?: boolean;
}

export interface HistoryOrg {
  /** В порядке, в каком их показывает панель. */
  folders: HistoryFolder[];
  /** Закреплённые записи: показываются отдельно сверху, своя папка у них при этом сохраняется. */
  pinned: string[];
  /** Запись → папка. */
  placed: Record<string, string>;
}

export const HISTORY_FOLDER_NAME_MAX = 60;

const KEY = /^(chat|run):[\w.-]{1,128}$/;

/** Порядок в файле с диска или из окна: без дублей, без ссылок на несуществующие папки, имена — непустые и не длиннее предела. */
export function normalizeHistoryOrg(raw: unknown): HistoryOrg {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof HistoryOrg, unknown>>;
  const folders: HistoryFolder[] = [];
  const ids = new Set<string>();
  for (const f of Array.isArray(o.folders) ? o.folders : []) {
    if (!f || typeof f !== 'object') continue;
    const { id, name, collapsed } = f as Partial<HistoryFolder>;
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || ids.has(id)) continue;
    const n = typeof name === 'string' ? name.trim().slice(0, HISTORY_FOLDER_NAME_MAX) : '';
    ids.add(id);
    folders.push({ id, name: n || 'Папка', ...(collapsed === true ? { collapsed: true } : {}) });
  }
  const pinned = [...new Set((Array.isArray(o.pinned) ? o.pinned : []).filter((k): k is string => typeof k === 'string' && KEY.test(k)))];
  const placed: Record<string, string> = {};
  if (o.placed && typeof o.placed === 'object')
    for (const [k, v] of Object.entries(o.placed as Record<string, unknown>))
      if (KEY.test(k) && typeof v === 'string' && ids.has(v)) placed[k] = v;
  return { folders, pinned, placed };
}
