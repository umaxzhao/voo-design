import { clippedArtworkBounds } from "../src/canvas/editor/workspace-camera-clipped-bounds.js";
import { paintedNodeBounds } from "../src/canvas/editor/painted-node-bounds.js";
import { effectivePage } from "../src/canvas/editor/scene_model.js";

import { loadArtwork, paintViewport, request } from "./gpui-canvas-artwork-page.mjs";

const token = location.hash.slice(1);
function artworkBounds(doc) {
  const page = effectivePage(doc);
  if (!doc.isCanvasRoot) return page;
  const clipped = clippedArtworkBounds(doc);
  if (clipped) return clipped;
  let left = page.x, top = page.y, right = left + page.width, bottom = top + page.height;
  for (const node of doc.nodes) {
    if (node.visible === false) continue;
    const box = paintedNodeBounds(node);
    left = Math.min(left, box.x); top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width); bottom = Math.max(bottom, box.y + box.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

async function exportLevel(engine, bounds, ids, scale, index) {
  // Paint the complete level first, so a tile boundary cannot split a blur,
  // clipping chain or transparent group. Geometry is in document space.
  const atlas = document.createElement("canvas");
  const tile = document.createElement("canvas");
  const pixelWidth = Math.round(bounds.width * scale), pixelHeight = Math.round(bounds.height * scale);
  const dpr = window.devicePixelRatio;
  const result = { scale, sourceDpr: dpr, pixelWidth, pixelHeight, tiles: [] };
  try {
    const source = paintViewport(atlas, engine, ids, { x: bounds.x, y: bounds.y, width: pixelWidth, height: pixelHeight, scale });
    for (let y = 0; y < pixelHeight; y += 1024) {
      for (let x = 0; x < pixelWidth; x += 1024) {
        const w = Math.min(1024, pixelWidth - x), h = Math.min(1024, pixelHeight - y);
        tile.width = w; tile.height = h;
        const pixels = source.getImageData(x, y, w, h);
        tile.getContext("2d").putImageData(pixels, 0, 0);
        if (source.isContextLost?.()) throw new Error("Artwork canvas lost during export");
        const png = await new Promise(resolve => tile.toBlob(resolve, "image/png"));
        if (!png) throw new Error("Could not encode artwork tile");
        const file = `level-${index}-${x}-${y}.png`;
        await request(file, png);
        result.tiles.push({ file, x: bounds.x + x / scale, y: bounds.y + y / scale, width: w / scale, height: h / scale });
      }
    }
    return result;
  } finally { atlas.width = atlas.height = tile.width = tile.height = 0; }
}

async function run() {
  const {config, result, engine, doc, ids, sourcePage, importMs} = await loadArtwork();
  const contentBounds = artworkBounds(doc);
  if (!Object.values(contentBounds).every(Number.isFinite) || !(contentBounds.width > 0 && contentBounds.height > 0)) {
    throw new Error("The imported page has invalid artwork bounds");
  }
  const x = Math.floor(contentBounds.x), y = Math.floor(contentBounds.y);
  // All four sampling densities have whole-pixel dimensions on this extent.
  const bounds = { x, y, width: Math.ceil((contentBounds.x + contentBounds.width - x) / 100) * 100,
    height: Math.ceil((contentBounds.y + contentBounds.height - y) / 100) * 100 };
  const manifest = { version: 1, ...config, sourcePage, renderer: config.renderer ?? "system-wkwebview", importMs,
    missingFonts: result.missingFonts?.map(font => font.family) ?? [], contentBounds, bounds, nodeCount: ids.length, levels: [] };
  for (const [i, scale] of [0.13, 0.52, 1.04, 2.08].entries()) {
    const start = performance.now();
    const level = await exportLevel(engine, bounds, ids, scale, i);
    level.paintAndWriteMs = Math.round(performance.now() - start);
    manifest.levels.push(level);
  }
  await request("manifest", JSON.stringify(manifest));
}

run().then(() => window.webkit.messageHandlers.vooExport.postMessage({ token, status: "done" }),
  error => window.webkit.messageHandlers.vooExport.postMessage({ token, status: "error", message: String(error.message ?? error) }));
