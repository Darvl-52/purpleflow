// Действия горячих клавиш по кнопке: справку (⌘/) из боковой панели, палитру с главной — то же, что клавиши.
import type { PaneId, ShortcutId } from './shortcuts';

const EVENT = 'purpleflow:shortcut';

export function triggerShortcut(id: ShortcutId) {
  window.dispatchEvent(new CustomEvent<ShortcutId>(EVENT, { detail: id }));
}

const PANE = 'purpleflow:pane';

/** ⌘1…⌘8: вкладку открывает полоса справа в чате — она знает, какие вкладки сейчас есть и какая открыта. */
export function triggerPane(pane: PaneId) {
  window.dispatchEvent(new CustomEvent<PaneId>(PANE, { detail: pane }));
}

export function onPane(fn: (pane: PaneId) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<PaneId>).detail);
  window.addEventListener(PANE, h);
  return () => window.removeEventListener(PANE, h);
}

export function onShortcut(fn: (id: ShortcutId) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<ShortcutId>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
