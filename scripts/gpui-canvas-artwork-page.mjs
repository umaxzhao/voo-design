// Loaded only by the loopback exporter, in the system WebView used by the app.
import { useDesignStore } from "../src/store/design_store.js";
import { isEditorEngineReady } from "../src/canvas/editor-engine-events.js";
import { openVooProject } from "../src/canvas/store/project_io.js";
import { clippingResources } from "../src/canvas/editor/clipping-chain-cache.js";
const token = location.hash.slice(1);
export async function request(name, body) {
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

export async function loadArtwork() {
  const config = await (await request("config")).json();
  await waitFor(() => document.querySelector("input[type=file][accept^='.voo,.zip']"), "the editor");
  const started = performance.now();
  const bytes = new Uint8Array(await (await request("source")).arrayBuffer());
  const result = await openVooProject({ pickedSource: { name: config.sourceName, bytes } });
  if (!result.success) throw new Error("Could not import the Figma file");
  const imported = useDesignStore.getState(), pageId = imported.editingNodeId;
  if (!pageId || !imported.activeDocumentId || imported.fileName !== result.fileName) {
    throw new Error("The imported document did not become active");
  }
  let engine;
  try {
    await waitFor(() => {
      const current = useDesignStore.getState();
      engine = window.__vooEditors?.[pageId];
      return current.activeDocumentId === imported.activeDocumentId && current.editingNodeId === pageId &&
        current.fileName === result.fileName && isEditorEngineReady(engine);
    }, "the imported page");
  } catch (error) {
    const current = useDesignStore.getState();
    throw new Error(`${error.message} (active document=${current.activeDocumentId === imported.activeDocumentId}, active page=${current.editingNodeId === pageId}, file=${current.fileName === result.fileName}, engine=${Boolean(engine)}, ready=${isEditorEngineReady(engine)})`);
  }
  const doc = engine.getDocument(), ids = doc.nodes.map(n => n.id);
  const sourcePage = imported.nodes.find(node => node.id === pageId)?.data?.label ?? null;
  await waitFor(() => clippingResources(doc.nodes, engine.getNodeBitmap, engine.getNodeMask)?.every(
    (value, i) => i % 2 || (value && (value.naturalWidth ?? value.width) > 0)), "referenced images and masks");
  await document.fonts.ready;
  return {config, result, engine, doc, ids, sourcePage, importMs: Math.round(performance.now() - started)};
}

export function paintViewport(canvas, engine, ids, { x, y, width, height, scale }, sourceBitmaps) {
  const dpr = window.devicePixelRatio, zoom = scale / dpr;
  engine.renderLayerPass(canvas, ids, { stageWidth: width / dpr, stageHeight: height / dpr,
    sourceBitmaps, detailSampling: sourceBitmaps !== undefined,
    viewport: { zoom, panX: -x * zoom, panY: -y * zoom } });
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width !== width || canvas.height !== height || ctx.isContextLost?.()) {
    throw new Error("The WebView could not allocate the artwork at the requested density");
  }
  return ctx;
}
