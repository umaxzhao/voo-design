/**
 * Pixel-side evidence for the visual-feedback prototype.
 *
 * Pure image math over decoded PNGs: the canvas overview is the ground truth,
 * an exported node crop is checked against it, and overlap attribution is read
 * from paint order (the document's bottom-to-top node array) and then confirmed
 * on real pixels. No DOM and no editor state is needed here.
 */

import pngjs from "pngjs";

const { PNG } = pngjs;

export function decodePng(input) {
  const buffer = typeof input === "string"
    ? Buffer.from(input.slice(input.indexOf(",") + 1), "base64")
    : Buffer.from(input);
  const png = PNG.sync.read(buffer);
  return { width: png.width, height: png.height, data: png.data };
}

export function encodePng({ width, height, data }) {
  const png = new PNG({ width, height });
  png.data = Buffer.from(data);
  return PNG.sync.write(png);
}

export function dataUrlToBuffer(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,")) throw new Error("Expected a PNG data URL");
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

export function bufferToPngDataUrl(buffer) {
  return `data:image/png;base64,${Buffer.from(buffer).toString("base64")}`;
}

export function hexToRgb(hex) {
  const value = String(hex ?? "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16));
}

export function pixelAt(image, x, y) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= image.width || py >= image.height) return null;
  const offset = (py * image.width + px) * 4;
  return [image.data[offset], image.data[offset + 1], image.data[offset + 2], image.data[offset + 3]];
}

/** Largest per-channel difference (alpha included) between two RGBA pixels. */
export function pixelDistance(a, b) {
  if (!a || !b) return Infinity;
  return Math.max(...a.map((value, index) => Math.abs(value - b[index])));
}

export function inkStats(image) {
  let opaque = 0;
  let total = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      total += 1;
      const alpha = image.data[(y * image.width + x) * 4 + 3];
      if (alpha <= 16) continue;
      opaque += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return {
    width: image.width,
    height: image.height,
    opaquePixels: opaque,
    coverage: total ? opaque / total : 0,
    inkBounds: opaque ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
  };
}

/** Most common opaque colour, quantised to absorb antialiasing at the edges. */
export function dominantColor(image, { alphaMin = 200, step = 4 } = {}) {
  const counts = new Map();
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const offset = (y * image.width + x) * 4;
      if (image.data[offset + 3] < alphaMin) continue;
      const key = [0, 1, 2]
        .map(channel => Math.min(255, Math.round(image.data[offset + channel] / step) * step))
        .join(",");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((left, right) => right[1] - left[1])[0];
  return best ? { rgb: best[0].split(",").map(Number), count: best[1] } : null;
}

/**
 * Compares a node crop with the same rectangle of the canvas overview.
 * Only pixels the crop actually paints (alpha >= 250) are compared, so text
 * antialiasing and transparent backdrop do not count as mismatches.
 */
export function compareCropToCanvas(crop, canvas, box, { tolerance = 24, minAlpha = 250 } = {}) {
  if (!crop || !canvas || !box) return { ok: false, reason: "missing-image" };
  let compared = 0;
  let matched = 0;
  let totalDelta = 0;
  let maxDelta = 0;
  for (let y = 0; y < crop.height; y += 1) {
    for (let x = 0; x < crop.width; x += 1) {
      const offset = (y * crop.width + x) * 4;
      if (crop.data[offset + 3] < minAlpha) continue;
      const source = [crop.data[offset], crop.data[offset + 1], crop.data[offset + 2], 255];
      const target = pixelAt(canvas, box.x + x, box.y + y);
      if (!target) continue;
      const delta = pixelDistance(source, target);
      compared += 1;
      totalDelta += delta;
      if (delta > maxDelta) maxDelta = delta;
      if (delta <= tolerance) matched += 1;
    }
  }
  return {
    ok: compared > 0 && matched / compared >= 0.98,
    compared,
    matched,
    matchRatio: compared ? matched / compared : 0,
    meanDelta: compared ? totalDelta / compared : null,
    maxDelta,
    tolerance,
  };
}

const pointInBox = (point, node) =>
  point.x >= node.x && point.x < node.x + node.width &&
  point.y >= node.y && point.y < node.y + node.height;

const hasSolidFill = node => Boolean(node?.fill) && (node?.opacity ?? 1) > 0.5 && node?.visible !== false;
const kindOf = node => node?.kind ?? node?.type;

/** The last painted solid layer under a point (the node array is bottom-to-top). */
export function topmostSolidAt(nodes, point) {
  let hit = null;
  for (const node of nodes) {
    if (!hasSolidFill(node) || !pointInBox(point, node)) continue;
    if (["text", "image", "path"].includes(kindOf(node))) continue;
    hit = node;
  }
  return hit;
}

function samplePoints(node, grid = 5) {
  const inset = Math.min(6, Math.max(1, Math.min(node.width, node.height) / 4));
  const left = node.x + inset;
  const top = node.y + inset;
  const width = Math.max(1, node.width - inset * 2);
  const height = Math.max(1, node.height - inset * 2);
  const points = [];
  for (let row = 0; row < grid; row += 1) {
    for (let column = 0; column < grid; column += 1) {
      points.push({
        x: left + (width * (column + 0.5)) / grid,
        y: top + (height * (row + 0.5)) / grid,
      });
    }
  }
  return points;
}

/**
 * Maps sample pixels back to stable node IDs.
 *
 * For every solid layer it finds a point the layer actually owns (no later
 * solid layer covers it), then checks that the canvas pixel there equals the
 * layer's fill and that the layer's own crop agrees. Overlap samples record
 * which node wins at the shared pixels.
 */
export function mapPixelsToNodes({ doc, canvas, crops = new Map(), tolerance = 24, minArea = 64 }) {
  const nodes = (doc?.nodes ?? []).filter(node => node && node.visible !== false);
  const entries = [];
  const skipped = [];
  for (const node of nodes) {
    if (!hasSolidFill(node) || Math.max(0, node.width) * Math.max(0, node.height) < minArea) continue;
    if (["text", "image", "path"].includes(kindOf(node))) continue;
    const expected = hexToRgb(node.fill);
    if (!expected) { skipped.push({ nodeId: node.id, reason: "non-hex-fill" }); continue; }
    let chosen = null;
    for (const point of samplePoints(node)) {
      const topmost = topmostSolidAt(nodes, point);
      if (topmost?.id !== node.id) continue;
      const actual = pixelAt(canvas, point.x, point.y);
      if (!actual) continue;
      const distance = pixelDistance([...expected, 255], actual);
      if (distance > tolerance) continue;
      chosen = { point, actual, distance };
      break;
    }
    if (!chosen) { skipped.push({ nodeId: node.id, reason: "fully-covered-or-colour-mismatch" }); continue; }
    const crop = crops.get(node.id) ?? null;
    const cropPixel = crop ? pixelAt(crop.image, chosen.point.x - crop.box.x, chosen.point.y - crop.box.y) : null;
    entries.push({
      nodeId: node.id,
      name: node.name ?? null,
      kind: kindOf(node),
      samplePoint: { x: Math.round(chosen.point.x), y: Math.round(chosen.point.y) },
      expectedFill: node.fill,
      canvasPixel: chosen.actual.slice(0, 3),
      colourDelta: chosen.distance,
      cropPixel: cropPixel ? cropPixel.slice(0, 3) : null,
      cropDelta: cropPixel ? pixelDistance(cropPixel, chosen.actual) : null,
      topmostNodeId: node.id,
    });
  }
  return { entries, skipped };
}

/** Stable identity of the pixel -> node map, used to compare before and after. */
export function mappingSignature(mapping) {
  return mapping.entries
    .map(entry => `${entry.samplePoint.x},${entry.samplePoint.y}:${entry.nodeId}:${entry.expectedFill}`)
    .sort()
    .join("|");
}

/** Per-pixel difference, split into a declared region and the rest. */
export function diffImages(before, after, region = null, { tolerance = 8 } = {}) {
  if (before.width !== after.width || before.height !== after.height) {
    return { ok: false, reason: "size-mismatch", before: [before.width, before.height], after: [after.width, after.height] };
  }
  let changedInside = 0;
  let changedOutside = 0;
  let total = 0;
  const changedPoints = [];
  for (let y = 0; y < before.height; y += 1) {
    for (let x = 0; x < before.width; x += 1) {
      total += 1;
      const offset = (y * before.width + x) * 4;
      const a = [before.data[offset], before.data[offset + 1], before.data[offset + 2], before.data[offset + 3]];
      const b = [after.data[offset], after.data[offset + 1], after.data[offset + 2], after.data[offset + 3]];
      if (pixelDistance(a, b) <= tolerance) continue;
      const inside = region && x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height;
      if (inside) changedInside += 1; else { changedOutside += 1; if (changedPoints.length < 20) changedPoints.push({ x, y }); }
    }
  }
  return { ok: changedOutside === 0, changedInside, changedOutside, total, region, tolerance, changedPoints };
}

export function unionBox(boxes) {
  const list = boxes.filter(Boolean);
  if (!list.length) return null;
  const x = Math.min(...list.map(box => box.x));
  const y = Math.min(...list.map(box => box.y));
  const right = Math.max(...list.map(box => box.x + box.width));
  const bottom = Math.max(...list.map(box => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

export function expandBox(box, amount = 4) {
  return box ? { x: box.x - amount, y: box.y - amount, width: box.width + amount * 2, height: box.height + amount * 2 } : null;
}
