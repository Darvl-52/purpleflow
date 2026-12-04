// Папки и закреплённые записи истории: чистые операции над HistoryOrg (хранит ядро, history-folders.json)
// и раскладка истории по разделам — для боковой панели.
import type { HistoryFolder, HistoryOrg } from '@purpleflow/core';

export const EMPTY_ORG: HistoryOrg = { folders: [], pinned: [], placed: {} };

export const historyKey = (kind: 'chat' | 'run', id: string) => `${kind}:${id}`;

export function newFolderId(): string {
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Новая папка — в начало списка: только что созданная должна быть на виду. */
export function addFolder(org: HistoryOrg, name: string, id = newFolderId()): { org: HistoryOrg; id: string } {
  return { org: { ...org, folders: [{ id, name: name.trim() || 'Новая папка' }, ...org.folders] }, id };
}

export function renameFolder(org: HistoryOrg, id: string, name: string): HistoryOrg {
  const n = name.trim();
  if (!n) return org;
  return { ...org, folders: org.folders.map((f) => (f.id === id ? { ...f, name: n } : f)) };
}

export function toggleFolder(org: HistoryOrg, id: string): HistoryOrg {
  return {
    ...org,
    folders: org.folders.map((f) => {
      if (f.id !== id) return f;
      const { collapsed, ...rest } = f;
      return collapsed ? rest : { ...rest, collapsed: true };
    }),
  };
}

/** Папка удаляется, её чаты и задачи возвращаются в общую историю — сами они не удаляются. */
export function removeFolder(org: HistoryOrg, id: string): HistoryOrg {
  return {
    ...org,
    folders: org.folders.filter((f) => f.id !== id),
    placed: Object.fromEntries(Object.entries(org.placed).filter(([, f]) => f !== id)),
  };
}

/** Положить запись в папку; null — убрать из папки. */
export function moveTo(org: HistoryOrg, key: string, folder: string | null): HistoryOrg {
  const placed = { ...org.placed };
  if (folder && org.folders.some((f) => f.id === folder)) placed[key] = folder;
  else delete placed[key];
  return { ...org, placed };
}

export function setPinned(org: HistoryOrg, key: string, pinned: boolean): HistoryOrg {
  const rest = org.pinned.filter((k) => k !== key);
  return { ...org, pinned: pinned ? [key, ...rest] : rest };
}

/** Запись удалена — забыть о ней. */
export function forget(org: HistoryOrg, key: string): HistoryOrg {
  if (!org.pinned.includes(key) && !(key in org.placed)) return org;
  const { [key]: _, ...placed } = org.placed;
  return { ...org, pinned: org.pinned.filter((k) => k !== key), placed };
}

export interface Arranged<T> {
  pinned: T[];
  folders: { folder: HistoryFolder; items: T[] }[];
  rest: T[];
}

/**
 * Раскладка уже отсортированной (свежие сверху) истории: закреплённые — отдельно, потом папки, остальное — как было.
 * Закреплённая запись видна только среди закреплённых; открепили — вернулась в свою папку.
 * showEmpty — показывать папки, в которых ничего не нашлось (без поиска и фильтра: пустая папка — тоже папка).
 */
export function arrange<T extends { key: string }>(items: T[], org: HistoryOrg, showEmpty: boolean): Arranged<T> {
  const pins = new Set(org.pinned);
  const byFolder = new Map<string, T[]>(org.folders.map((f) => [f.id, []]));
  const pinned: T[] = [];
  const rest: T[] = [];
  for (const it of items) {
    if (pins.has(it.key)) pinned.push(it);
    else {
      const folder = byFolder.get(org.placed[it.key]);
      if (folder) folder.push(it);
      else rest.push(it);
    }
  }
  const folders = org.folders.map((folder) => ({ folder, items: byFolder.get(folder.id)! })).filter((f) => showEmpty || f.items.length);
  return { pinned, folders, rest };
}
