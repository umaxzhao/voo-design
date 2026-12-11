import { dataUrlToBlob } from "../../shared/db_wire.js";

/** Image ids a scene references, from layers, their stacked fills and an image stroke. */
export function figmaImageIds(sceneDoc) {
  const ids = new Set();
  for (const node of sceneDoc?.nodes ?? []) {
    if (node.imageId) ids.add(node.imageId);
    // An image stroke paints the same kind of asset as a fill.
    if (node.strokeImageId) ids.add(node.strokeImageId);
    for (const fill of node.fills ?? []) {
      if (fill.imageId) ids.add(fill.imageId);
    }
  }
  return ids;
}

/**
 * Pixel dimensions from the image header, without decoding it. Returns null
 * for formats whose size is not in the first bytes (unknown types, SVG
 * without explicit size) — the export then writes 0 as before.
 */
export function imageSizeOf(bytes) {
  if (!bytes || bytes.length < 10) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (from, to) => Array.from(bytes.subarray(from, to), (b) => String.fromCharCode(b)).join("");
  // PNG: signature, IHDR length+type, then width/height big-endian.
  if (bytes[0] === 137 && ascii(8, 12) === "\u0000\u0000\u0000\r" && ascii(12, 16) === "IHDR") {
    return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
  }
  // GIF: logical screen size little-endian at 6.
  if (ascii(0, 3) === "GIF") {
    return { width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8) };
  }
  // JPEG: scan segments for a start-of-frame marker.
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length && bytes[at] === 0xff) {
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: view.getUint16(at + 5, false), width: view.getUint16(at + 7, false) };
      }
      const length = view.getUint16(at + 2, false);
      if (!(length > 1)) return null;
      at += 2 + length;
    }
    return null;
  }
  // WebP: VP8X stores canvas sizes minus one; VP8/VP8L store 14-bit fields.
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" && bytes.length >= 30) {
    const chunk = ascii(12, 16);
    if (chunk === "VP8X") {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height };
    }
    if (chunk === "VP8L" && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 ") {
      const bits = view.getUint32(26, true);
      return { width: bits & 0x3fff, height: (bits >> 16) & 0x3fff };
    }
    return null;
  }
  // SVG: explicit width/height, else the viewBox size.
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const tag = head.match(/<svg[^>]*>/i)?.[0];
  if (tag) {
    const width = tag.match(/\bwidth="([\d.]+)"/i)?.[1];
    const height = tag.match(/\bheight="([\d.]+)"/i)?.[1];
    if (width && height) return { width: Math.round(Number(width)), height: Math.round(Number(height)) };
    const box = tag.match(/viewBox="[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)"/i);
    if (box) return { width: Math.round(Number(box[3])), height: Math.round(Number(box[4])) };
  }
  return null;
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
    const size = imageSizeOf(bytes);
    assets.set(id, { hash, hashHex, bytes, name: id, ...(size ? { width: size.width, height: size.height } : {}) });
  }
  return assets;
}
