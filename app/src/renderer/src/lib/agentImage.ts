/**
 * Картинка для агента: больше AGENT_IMAGE_SIDE точек по большей стороне — уменьшаем в окне перед отправкой.
 * claude получает картинки прямо в сообщении, а API в переписке больше чем с 20 картинками отказывает тем, что
 * крупнее 2000 точек; скриншот ретина-экрана (2874×1562) — как раз такой. Уменьшить в ядре нечем: там нет холста.
 */
export const AGENT_IMAGE_SIDE = 2000;

const RESIZABLE = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** Байты файла для отправки: картинка крупнее предела — уменьшенная в том же формате, остальное — как есть. */
export async function agentFileBytes(file: File, side = AGENT_IMAGE_SIDE): Promise<Uint8Array> {
  const raw = async () => new Uint8Array(await file.arrayBuffer());
  if (!RESIZABLE.has(file.type)) return raw();
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return raw();
  }
  try {
    const big = Math.max(bmp.width, bmp.height);
    if (big <= side) return raw();
    const k = side / big;
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    const g = c.getContext('2d');
    if (!g) return raw();
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await c.convertToBlob({ type: file.type, quality: 0.9 });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bmp.close();
  }
}
