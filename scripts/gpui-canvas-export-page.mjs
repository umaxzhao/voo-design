// Loaded only by the loopback exporter, in the system WebView used by the app.
import { openVooProject } from "../src/canvas/store/project_io.js";
import { clippingResources } from "../src/canvas/editor/clipping-chain-cache.js";
import { clippedArtworkBounds } from "../src/canvas/editor/workspace-camera-clipped-bounds.js";
import { paintedNodeBounds } from "../src/canvas/editor/painted-node-bounds.js";
import { effectivePage } from "../src/canvas/editor/scene_model.js";

const token = location.hash.slice(1);
async function request(name, body) {
  const response = await fetch("/__gpui/" + name, {
    method: body ? "POST" : "GET", headers: { "X-Voo-Export": token }, body,
  });
  if (!response.ok) throw new Error(`Export ${name} failed (${response.status}): ${await response.text()}`);
  return response;
}

async function waitFor(check, description) {
  const deadline = performance.now() + 60000;
  do {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 80));
  } while (performance.now() < deadline);
  throw new Error("Timed out waiting for " + description);
}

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
  const dpr = window.devicePixelRatio, zoom = scale / dpr;
  const result = { scale, sourceDpr: dpr, pixelWidth, pixelHeight, tiles: [] };
  try {
    engine.renderLayerPass(atlas, ids, { stageWidth: pixelWidth / dpr, stageHeight: pixelHeight / dpr,
      viewport: { zoom, panX: -bounds.x * zoom, panY: -bounds.y * zoom } });
    const source = atlas.getContext("2d");
    if (!source || atlas.width !== pixelWidth || atlas.height !== pixelHeight) {
      throw new Error("The WebView could not allocate the artwork at the requested density");
    }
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
  const config = await (await request("config")).json();
  await waitFor(() => document.querySelector("input[type=file][accept^='.voo,.zip']"), "the editor");
  const started = performance.now();
  const bytes = new Uint8Array(await (await request("source")).arrayBuffer());
  const result = await openVooProject({ pickedSource: { name: config.sourceName, bytes } });
  if (!result.success) throw new Error("Could not import the Figma file");
  const fileName = config.sourceName.replace(/\.fig$/i, "") + " (VOO).fig";
  await waitFor(() => window.__vooStore?.fileName === fileName && window.__vooEditor?.getDocument().nodes.length &&
    document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.dataset.openGuard === "off", "the imported page");
  const engine = window.__vooEditor, doc = engine.getDocument(), ids = doc.nodes.map(n => n.id);
  await waitFor(() => clippingResources(doc.nodes, engine.getNodeBitmap, engine.getNodeMask)?.every(
    (value, i) => i % 2 || (value && (value.naturalWidth ?? value.width) > 0)), "referenced images and masks");
  await document.fonts.ready;
  const importMs = Math.round(performance.now() - started);
  const contentBounds = artworkBounds(doc);
  if (!Object.values(contentBounds).every(Number.isFinite) || !(contentBounds.width > 0 && contentBounds.height > 0)) {
    throw new Error("The imported page has invalid artwork bounds");
  }
  const x = Math.floor(contentBounds.x), y = Math.floor(contentBounds.y);
  // All four sampling densities have whole-pixel dimensions on this extent.
  const bounds = { x, y, width: Math.ceil((contentBounds.x + contentBounds.width - x) / 100) * 100,
    height: Math.ceil((contentBounds.y + contentBounds.height - y) / 100) * 100 };
  const state = window.__vooStore;
  const sourcePage = state.nodes?.find(node => node.id === state.editingNodeId)?.data?.label ?? null;
  const manifest = { version: 1, ...config, sourcePage, renderer: "system-wkwebview", importMs,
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
