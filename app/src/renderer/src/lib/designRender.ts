// Отрисовка макета по просьбе main: скриншот и экспорт для агента (MCP дизайна). Макет берём у хозяина документа —
// тот же, что видят сессии, даже если экран дизайна сейчас закрыт.
import { exportPng } from '../components/DesignCanvas';
import { bridge, cleanErr } from './api';
import { buildDoc, nodeAt } from './designDoc';
import { DesignResources } from './designResources';
import { exportSvg } from './designSvg';
import { closeLibs, importsOf, openLibs } from './designLibs';
import type { RawPen } from '@purpleflow/design';

const dirName = (p: string) => p.replace(/[\\/][^\\/]*$/, '') || p;

export function startDesignRenderService(): () => void {
  return bridge.design.onRender(async (req) => {
    let opened = false;
    try {
      const { raw } = await bridge.design.open(req.file);
      opened = true;
      const res = new DesignResources(dirName(req.file), () => {});
      // Общая дизайн-система макета — тоже: без неё токены «$ds:…» и её компоненты не нарисуются.
      const { libs } = await openLibs(req.file, raw as unknown as RawPen);
      try {
        const doc = await buildDoc(raw as unknown as RawPen, res, undefined, importsOf(libs));
        const node = req.path ? nodeAt(doc, req.path) : doc.children[0];
        if (!node) throw new Error(`Нет узла ${req.path ?? ''}`);
        await res.preload(node);
        // Превью: масштаб — чтобы длинная сторона уложилась в fit.
        if (req.fit) req.scale = Math.min(1, req.fit / Math.max(1, node.$.ow, node.$.oh));
        const w = Math.round(node.$.ow * (req.format === 'png' ? req.scale : 1));
        const h = Math.round(node.$.oh * (req.format === 'png' ? req.scale : 1));
        const data =
          req.format === 'svg' ? new TextEncoder().encode(exportSvg(doc, node, res)) : await exportPng(doc, node, res, req.scale);
        await bridge.design.reply(req.id, {
          ok: true,
          data,
          mime: req.format === 'svg' ? 'image/svg+xml' : 'image/png',
          width: w,
          height: h,
        });
      } finally {
        res.dispose();
        closeLibs(libs);
      }
    } catch (e) {
      await bridge.design.reply(req.id, { ok: false, error: cleanErr(e) });
    } finally {
      if (opened) void bridge.design.close(req.file);
    }
  });
}
