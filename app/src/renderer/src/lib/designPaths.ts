// Пути картинок макета: url заливки → файл в папке макета.
/**
 * Путь картинки в папке макета из url заливки: без file://, без «?v=2» и «#…» (Pen и сайты ставят такие хвосты,
 * чтобы сбросить кэш, — на диске файла с ними нет), %-последовательности раскрыты.
 */
export function localImagePath(url: string): string {
  const rel = url.replace(/^file:\/\//, '').replace(/[?#].*$/, '');
  try {
    return decodeURIComponent(rel);
  } catch {
    return rel;
  }
}
