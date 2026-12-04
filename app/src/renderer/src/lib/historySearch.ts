// «Поиск по истории» (⌘⇧F, палитра) открывает строку поиска в боковой панели: она слушает этот сигнал.
const EVENT = 'purpleflow:history-search';

export function requestHistorySearch() {
  // Панель могла только что развернуться — даём ей отрисоваться.
  requestAnimationFrame(() => window.dispatchEvent(new Event(EVENT)));
}

export function onHistorySearch(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
