import { dataUrlToBlob } from "../../shared/db_wire.js";

/** Image ids a scene references, from layers and their stacked fills. */
export function figmaImageIds(sceneDoc) {
  const ids = new Set();
  for (const node of sceneDoc?.nodes ?? []) {
    if (node.imageId) ids.add(node.imageId);
    for (const fill of node.fills ?? []) {
      if (fill.imageId) ids.add(fill.imageId);
    }
  }
  return ids;
}

/**
 * The native image assets a scene references, keyed by image id.
 *
 * `readAsset` resolves an id to a data URL. By default an id it cannot read is
 * skipped with a warning, so one missing picture never blocks the whole export;
 * a caller that must not lose an image passes `onMissing: "throw"`. The archive
 * stores images by content hash, so layers sharing one picture still write a
 * single entry.
 */
export async function collectFigmaImageAssets(sceneDoc, readAsset, { onMissing = "skip" } = {}) {
  const assets = new Map();
  for (const id of figmaImageIds(sceneDoc)) {
    let dataUrl;
    try {
      dataUrl = await readAsset(id);
    } catch (error) {
      if (onMissing === "throw") throw error;
      console.warn(`[FIG] Asset ${id} missing or unreadable during export:`, error);
      continue;
    }
    const blob = dataUrlToBlob(dataUrl);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
    const hashHex = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
    assets.set(id, { hash, hashHex, bytes, name: id });
  }
  return assets;
}
