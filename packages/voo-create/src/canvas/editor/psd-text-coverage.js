import { base64ToBytes, bytesToBase64 } from "../../shared/base64.js";
import { importedTextSignature } from "./imported-text-cache.js";

const surfaces = new WeakMap();
const MAX_PIXELS = 4_194_304;

/** A uniform Photoshop type layer may use different glyphs or antialiasing on this machine. */
export function capturePsdTextCoverage(layer, node) {
  const { width, height, data } = layer.imageData;
  if (layer.clipping || (layer.fillOpacity ?? 1) !== 1 || !/^#[0-9a-f]{6}$/i.test(node.fill) || !(data instanceof Uint8ClampedArray || data instanceof Uint8Array) ||
      !width || !height || width > 8192 || height > 8192 || width * height > MAX_PIXELS ||
      data.length !== width * height * 4 || !(node.width > 0 && node.height > 0)) return null;
  const color = parseInt(node.fill.slice(1), 16);
  const coverage = new Uint8Array(width * height);
  let ink = false;
  for (let i = 0; i < coverage.length; i++) {
    const p = i * 4;
    coverage[i] = data[p + 3];
    if (!coverage[i]) continue;
    if ((data[p] << 16 | data[p + 1] << 8 | data[p + 2]) !== color) return null;
    ink = true;
  }
  if (!ink) return null;
  return { width, height, coverage: bytesToBase64(coverage), fill: node.fill,
    offsetX: layer.left - node.x, offsetY: layer.top - node.y, boxWidth: node.width, boxHeight: node.height,
    signature: importedTextSignature(node) };
}

export function activePsdTextCoverage(node) {
  const cache = node.psdTextPixels;
  if (!cache || (node.stroke && node.strokeWidth > 0) || node.shadow?.enabled || !/^#[0-9a-f]{6}$/i.test(node.fill) ||
      node.fillHidden || node.fills?.length || node.strokes?.length ||
      cache.signature !== importedTextSignature(node)) return null;
  return cache;
}

export function psdTextCoverageBounds(node, cache) {
  const sx = node.width / cache.boxWidth, sy = node.height / cache.boxHeight;
  return { x: node.x + cache.offsetX * sx, y: node.y + cache.offsetY * sy,
    width: cache.width * sx, height: cache.height * sy };
}

/** One surface per immutable imported coverage mask, shared across paints and undo. */
export function psdTextCoverageCanvas(cache, fill) {
  const previous = surfaces.get(cache);
  if (previous?.fill === fill) return previous.canvas;
  const count = cache.width * cache.height;
  if (typeof document === "undefined" || !Number.isInteger(cache.width) || !Number.isInteger(cache.height) ||
      cache.width < 1 || cache.height < 1 || cache.width > 8192 || cache.height > 8192 || count > MAX_PIXELS ||
      cache.coverage?.length !== 4 * Math.ceil(count / 3)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = cache.width;
  canvas.height = cache.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rgba = ctx.createImageData(cache.width, cache.height), alpha = base64ToBytes(cache.coverage);
  const color = parseInt(fill.slice(1), 16);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    rgba.data[p] = color >>> 16; rgba.data[p + 1] = color >>> 8 & 255;
    rgba.data[p + 2] = color & 255; rgba.data[p + 3] = alpha[i];
  }
  ctx.putImageData(rgba, 0, 0);
  surfaces.set(cache, { fill, canvas });
  return canvas;
}
