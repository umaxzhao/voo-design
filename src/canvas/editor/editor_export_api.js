/**
 * Engine-facing export-domain API.
 *
 * Exposes single-node rasterisation, PSD export generation, and quick-mask logic.
 */

import { canWritePsdPointText, psdTextPixelBounds } from "./psd-type-export.js";
import { drawNode } from "./render_nodes.js";
import { nodeAABB } from "./scene_geometry.js";
import { NODE_KIND } from "./scene_model.js";
import { drawImageCrop } from "./image_layer_crop.js";
import { buildToneLut } from "./tone_lut.js";
import { readNodeTransform } from "./scene_state_contract.js";
import { isImagePaint } from "./render_basic_shapes.js";

/** ag-psd writes the red channel of an RGB mask. VOO mattes use alpha. */
function grayscaleMask(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("psd-canvas-unavailable");
  draw(ctx);
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = data[i + 3];
    data[i + 3] = 255;
  }
  return image;
}

/**
 * Engine-facing export-domain API.
 *
 * This is the first command-domain slice extracted from the createEditor
 * closure. It deliberately receives **live accessors** for state that the
 * engine reassigns (`doc`, `pixelSelection`) rather than value copies, and
 * stable object references for the subsystem handles it delegates to.
 *
 * ctx fields used here:
 * - getDoc(): () => current document (live)
 * - getPixelSelection(): () => current pixel selection (live)
 * - cache: bitmap cache object (stable)
 * - maskTools: mask subsystem (stable; exposes flushMasks/maskSourceOf/quickMaskFromSelection)
 * - paintTools: paint subsystem (stable; exposes flushPaints)
 * - glAdjustments: GPU adjustment renderer handle (stable; nullable)
 */
export function createExportApi({
  getDoc,
  getPixelSelection,
  cache,
  maskTools,
  paintTools,
  glAdjustments,
  renderComposite = null,
}) {
  /**
   * One node rendered on its own at its page size — the raster a PSD layer
   * wants. Adjustments bake into the pixels (which is what the editor shows);
   * a background-removal matte becomes a layer mask.
   */
  function renderNodeImageData(node) {
    if (!node) return null;
    const hasTransform = Boolean(
      node.rotation || node.shear || node.perspectiveQuad,
    );
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const bounds = canWritePsdPointText(node) ? psdTextPixelBounds(node, ctx) : hasTransform
      ? nodeAABB(node)
      : { x: node.x, y: node.y, width: node.width, height: node.height };
    // PSD layer rectangles are integer pixel bounds. Render on the document's
    // pixel grid so fractional edges keep their original antialias coverage.
    const left = Math.floor(bounds.x);
    const top = Math.floor(bounds.y);
    const width = Math.max(1, Math.ceil(bounds.x + bounds.width) - left);
    const height = Math.max(1, Math.ceil(bounds.y + bounds.height) - top);
    canvas.width = width;
    canvas.height = height;
    ctx.translate(-left, -top);
    const gpu = glAdjustments
      ? {
          renderer: glAdjustments,
          viewport: { zoom: 1, panX: 0, panY: 0 },
          dpr: 1,
          fullResolution: true,
        }
      : null;
    const matte = maskTools?.maskSourceOf?.(node);
    // Styles and spatial filters may paint outside masked pixels. Keep their
    // raster result when it cannot be represented by a separate PSD mask.
    const separateMask = matte && node.kind === NODE_KIND.IMAGE && !hasTransform && !node.flipH && !node.flipV &&
      readNodeTransform(node, { ignoreIdentity: true }).kind === "none" &&
      (!node.fill || node.fill === "transparent" || isImagePaint(node.fill)) &&
      !node.fills?.length && !node.strokeWidth && !node.strokes?.length &&
      !node.layerBlur && !node.backgroundBlur && !(node.noise?.opacity > 0) &&
      !Object.values(node.effects ?? {}).some(effect => effect?.enabled) &&
      !buildToneLut(node.adjustments).active;
    drawNode(
      ctx,
      { ...node, visible: true, opacity: 1, blendMode: "source-over" },
      (n) => cache.get(n) ?? null,
      () => separateMask ? null : matte,
      gpu,
      false,
    );
    const imageData = ctx.getImageData(0, 0, width, height);
    const maskData = separateMask ? grayscaleMask(width, height, maskCtx => {
      maskCtx.translate(-left, -top);
      drawImageCrop(maskCtx, matte, node, cache.get(node) ?? matte);
    }) : null;
    return {
      imageData,
      maskData,
      bounds: { top, left, bottom: top + height, right: left + width },
    };
  }

  return {
    renderNodeImageData,
    /** The whole document as PSD bytes (ArrayBuffer). */
    async exportPsd() {
      await maskTools.flushMasks();
      await paintTools.flushPaints();
      const doc = getDoc();
      if (doc.psdDepth > 8) {
        const [{ unchangedPsdBytes }, { useDesignStore }] = await Promise.all([
          import("../store/psd-source.js"), import("../../store/design_store.js"),
        ]);
        const original = await unchangedPsdBytes(useDesignStore.getState().psdSource, doc);
        if (original) return original;
      }
      const { buildPsd, encodePsd } = await import("./psd_export.js");
      const maskedAdjustments = doc.nodes.filter(node => node.kind === NODE_KIND.ADJUSTMENT && node.maskId);
      if (maskedAdjustments.length) await cache.preload(maskedAdjustments);
      const psd = buildPsd({
        doc,
        renderAdjustmentMask(node) {
          const matte = maskTools.maskSourceOf(node);
          return matte && grayscaleMask(doc.width, doc.height, ctx =>
            ctx.drawImage(matte, 0, 0, doc.width, doc.height));
        },
        renderNode: renderNodeImageData,
        // The file's composite image must show the picture, not the bare page
        // colour — reuse the PNG export's whole-page render for it.
        renderComposite: renderComposite
          ? () => {
              const canvas = renderComposite();
              if (!canvas) return null;
              const ctx = canvas.getContext("2d");
              if (!ctx) return null;
              return ctx.getImageData(0, 0, canvas.width, canvas.height);
            }
          : null,
      });
      return encodePsd(psd);
    },
    /**
     * Quick mask: the current marquee / lasso / wand selection becomes an
     * editable matte on the node it was drawn over.
     */
    async quickMaskFromSelection() {
      const selection = getPixelSelection();
      if (!selection?.nodeId || !selection.contours?.length) return false;
      return maskTools.quickMaskFromSelection(
        selection.nodeId,
        selection.contours,
      );
    },
  };
}
