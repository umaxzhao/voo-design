// The editor's display cache intentionally caps large pictures at 2048 pixels.
// The read-only detail host owns a separate, bounded set for its current view.
import { BITMAP_BYTE_BUDGET_MAX, decodeBlob, decodeImageSource, estimateImageBytes } from "../src/canvas/editor/bitmap_cache.js";
import { displayOriginalSize } from "../src/canvas/editor/display-bitmap.js";
import { isImagePaint } from "../src/canvas/editor/render-paint-style.js";
import { clippingResources } from "../src/canvas/editor/clipping-chain-cache.js";
import { paintedNodeBounds } from "../src/canvas/editor/painted-node-bounds.js";
import { rectsIntersect } from "../src/canvas/editor/scene_geometry_bounds.js";
import { getImageBlobMap } from "../src/canvas/store/db.js";

async function original({ id, src }) {
  if (id) {
    const blob = (await getImageBlobMap([id])).get(id);
    if (blob) return decodeBlob(blob);
  }
  if (src?.startsWith("data:") || src?.startsWith("blob:")) return decodeImageSource(src);
  return null;
}

export function createDetailSources(nodes, engine, {
  load = original, sizeOf = displayOriginalSize, maxBytes = BITMAP_BYTE_BUDGET_MAX,
} = {}) {
  const images = new Map();
  // This page is immutable for the lifetime of the local detail renderer.
  const candidates = nodes.filter(node => node.visible !== false &&
    (node.imageId || node.src || node.maskId || isImagePaint(node.fill) || node.fills?.some(p => p.imageId || isImagePaint(p.fill))))
    .map(node => ({ node, bounds: paintedNodeBounds(node) }));

  function release(key) {
    images.get(key)?.close?.();
    images.delete(key);
  }

  return {
    async prepare({ x, y, width, height, scale }) {
      const view = { x, y, width: width / scale, height: height / scale };
      const needed = new Map();
      let reserved = 0;
      function include(id, src, preview) {
        const key = id ?? src, size = sizeOf(preview);
        if (!key || !size || needed.has(key)) return;
        const bytes = 4 * size.width * size.height;
        if (reserved + bytes > maxBytes) return;
        reserved += bytes;
        needed.set(key, { id, src, bytes });
      }
      for (const { node, bounds } of candidates) {
        if (!rectsIntersect(bounds, view)) continue;
        clippingResources([node], image => include(image.imageId, image.src, engine.getNodeBitmap(image)),
          mask => include(mask.maskId, null, engine.getNodeMask(mask)));
      }
      for (const key of images.keys()) if (!needed.has(key)) release(key);
      for (const [key, request] of needed) {
        if (images.has(key)) continue;
        // A stored source can be unreadable even after its display preview loaded.
        // Leave just that asset on the regular renderer and retry on a later view.
        let bitmap;
        try { bitmap = await load(request); }
        catch (error) {
          console.warn("Could not decode original GPUI image pixels", error);
          continue;
        }
        if (!bitmap) continue;
        if (estimateImageBytes(bitmap) <= request.bytes) images.set(key, bitmap);
        else bitmap.close?.();
      }
      return images;
    },
    clear() { for (const key of images.keys()) release(key); },
  };
}
