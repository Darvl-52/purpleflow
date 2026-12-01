// Сохранение макета: автосохранения нет — правки живут в памяти main до «Сохранить» (⌘S). Здесь — состояние записи
// макета и его общих систем для шапки сессии и сами действия.
import { useEffect, useMemo, useState } from 'react';
import type { DesignSaveState } from '../../../shared/ipc';
import { bridge } from './api';

export type SaveSummary = {
  state: DesignSaveState['state'];
  error: string | null;
  /** файлы, которые не сохранены (или с ошибкой, конфликтом) */
  files: string[];
};

const RANK: Record<DesignSaveState['state'], number> = { saved: 0, dirty: 1, error: 2, conflict: 3 };

/** Состояние записи набора файлов (макет и его библиотеки): худшее из них. */
export function useSaveState(files: string[]): SaveSummary {
  const key = files.join('\n');
  const [states, setStates] = useState<Record<string, DesignSaveState>>({});
  useEffect(() => {
    const list = key ? key.split('\n') : [];
    let live = true;
    const off = bridge.design.onSaveState((e) => {
      if (list.includes(e.file)) setStates((s) => ({ ...s, [e.file]: { state: e.state, error: e.error } }));
    });
    for (const f of list)
      void bridge.design
        .saveState(f)
        .then((st) => live && setStates((s) => ({ ...s, [f]: st })))
        .catch(() => {});
    return () => {
      live = false;
      off();
    };
  }, [key]);
  return useMemo(() => {
    const list = key ? key.split('\n') : [];
    let worst: SaveSummary = { state: 'saved', error: null, files: [] };
    for (const f of list) {
      const st = states[f];
      if (!st || st.state === 'saved') continue;
      worst.files.push(f);
      if (RANK[st.state] > RANK[worst.state]) worst = { ...worst, state: st.state, error: st.error };
    }
    return worst;
  }, [key, states]);
}

/** Записать все несохранённые файлы; ошибка записи — в состоянии (шапка её покажет). */
export async function saveAll(files: string[]): Promise<void> {
  for (const f of files) await bridge.design.save(f).catch(() => {});
}
