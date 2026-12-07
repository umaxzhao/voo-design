// Source pixels are regenerated only for the settled camera's physical viewport.
import { loadArtwork, paintViewport, request } from "./gpui-canvas-artwork-page.mjs";

import { createDetailSources } from "./gpui-canvas-detail-sources.mjs";

async function detail() {
  const { engine, doc, ids } = await loadArtwork();
  const sources = createDetailSources(doc.nodes, engine);
  const canvas = document.createElement("canvas");
  window.webkit.messageHandlers.vooExport.postMessage({ token: location.hash.slice(1), status: "ready" });
  try {
    for (;;) {
      const next = await request("next");
      if (next.status === 204) break;
      if (next.status === 202) continue;
      const view = await next.json();
      try {
        const bitmaps = await sources.prepare(view);
        const ctx = paintViewport(canvas, engine, ids, view, bitmaps);
        const png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
        if (!png || ctx.isContextLost?.()) throw new Error("Could not encode the detail viewport");
        await request("result/" + view.id, png);
      } catch (error) { await request("error/" + view.id, String(error.message ?? error)); }
    }
  } finally { sources.clear(); canvas.height = canvas.width = 0; }
}

detail().then(() => window.webkit.messageHandlers.vooExport.postMessage({token: location.hash.slice(1), status: "done"}),
  error => window.webkit.messageHandlers.vooExport.postMessage({token: location.hash.slice(1), status: "error", message: String(error.message ?? error)}));
