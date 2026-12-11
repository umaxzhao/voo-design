import { nodesToSvg } from "./editor_svg.js";
import { createSvgRasterResolver } from "./svg-raster-effects.js";
import { createSvgSceneRasterResolver } from "./svg-scene-raster.js";

/** SVG images must own their bytes rather than depend on a live cache or blob URL. */
export function exportSvgNodes(nodes, { cache = null, maskTools = null, measureCtx = null } = {}) {
  const images = new Map(), sizes = new Map(), masks = new Map();
  // The raster resolvers ask for the same node again; one lookup keeps the
  // bitmap identity stable so its bytes are encoded once.
  const nodeBitmaps = new Map();
  const bitmapOfNode = node => {
    if (!node) return null;
    if (!nodeBitmaps.has(node)) nodeBitmaps.set(node, cache?.get(node) ?? null);
    return nodeBitmaps.get(node);
  };
  const encoded = new WeakMap();
  const encode = bitmap => {
    if (encoded.has(bitmap)) return encoded.get(bitmap);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.naturalWidth || bitmap.width;
    canvas.height = bitmap.naturalHeight || bitmap.height;
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("SVG bitmap embedding requires a 2D context");
      ctx.drawImage(bitmap, 0, 0);
      const url = canvas.toDataURL("image/png");
      encoded.set(bitmap, url);
      return url;
    } finally { canvas.width = canvas.height = 0; }
  };
  for (const node of nodes) {
    // Image fills and masks reference bitmaps without being image nodes.
    const imageIds = new Set();
    if (node.imageId) imageIds.add(node.imageId);
    for (const paint of node.fills ?? []) if (paint?.imageId) imageIds.add(paint.imageId);
    for (const id of imageIds) {
      const bitmap = cache?.get({ imageId: id });
      if (bitmap) {
        images.set(id, encode(bitmap));
        sizes.set(id, { width: bitmap.naturalWidth || bitmap.width, height: bitmap.naturalHeight || bitmap.height });
      }
    }
    const mask = maskTools?.maskSourceOf?.(node) ?? cache?.getMask?.(node);
    if (mask && node.maskId) masks.set(node.maskId, encode(mask));
  }
  return nodesToSvg(nodes, {
    bitmapOf: id => images.get(id), bitmapSizeOf: id => sizes.get(id),
    maskOf: id => masks.get(id), measureCtx,
    rasterSceneOf: createSvgSceneRasterResolver({
      bitmapOf: bitmapOfNode,
      maskOf: node => maskTools?.maskSourceOf?.(node) ?? cache?.getMask?.(node),
    }),
    rasterOf: createSvgRasterResolver({
      bitmapOf: bitmapOfNode,
      maskOf: node => maskTools?.maskSourceOf?.(node) ?? cache?.getMask?.(node),
    }),
  });
}
