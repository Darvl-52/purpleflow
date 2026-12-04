// Действия горячих клавиш по кнопке: справку (⌘/) из боковой панели, палитру с главной — то же, что клавиши.
import type { ShortcutId } from './shortcuts';

const EVENT = 'purpleflow:shortcut';

export function triggerShortcut(id: ShortcutId) {
  window.dispatchEvent(new CustomEvent<ShortcutId>(EVENT, { detail: id }));
}

export function onShortcut(fn: (id: ShortcutId) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<ShortcutId>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
