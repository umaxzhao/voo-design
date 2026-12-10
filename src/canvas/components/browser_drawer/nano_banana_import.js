import { importGeneratedDesign } from "./generated_design_html.js";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"]/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
}[char]));

const boxStyle = (layer) =>
  `position:absolute;left:${layer.x}px;top:${layer.y}px;width:${layer.width}px;height:${layer.height}px;`;

function layerHtml(layer, assets) {
  if (layer.type === "text") {
    return `<div style="${boxStyle(layer)}color:${layer.style.fill};font-size:${layer.style.fontSize}px;font-weight:${layer.style.fontWeight};line-height:1.2">${escapeHtml(layer.text)}</div>`;
  }
  if (layer.type === "shape") {
    const paint = `fill="${layer.fill}" stroke="${layer.stroke}" stroke-width="${layer.strokeWidth}"`;
    if (layer.kind === "ellipse") {
      return `<svg style="${boxStyle(layer)}" viewBox="0 0 ${layer.width} ${layer.height}"><ellipse cx="${layer.width / 2}" cy="${layer.height / 2}" rx="${layer.width / 2}" ry="${layer.height / 2}" ${paint} /></svg>`;
    }
    if (layer.kind === "path" && Array.isArray(layer.points) && layer.points.length) {
      const points = layer.points.map((point) => `${Number(point.x ?? point[0] ?? 0)},${Number(point.y ?? point[1] ?? 0)}`).join(" ");
      return `<svg style="${boxStyle(layer)}" viewBox="0 0 ${layer.width} ${layer.height}"><polygon points="${points}" ${paint} /></svg>`;
    }
    return `<svg style="${boxStyle(layer)}" viewBox="0 0 ${layer.width} ${layer.height}"><rect width="${layer.width}" height="${layer.height}" ${paint} /></svg>`;
  }
  if (layer.type === "svg") {
    return `<div style="${boxStyle(layer)}">${layer.svg}</div>`;
  }
  if (layer.type === "image") {
    const asset = assets[layer.assetId];
    return `<img alt="${escapeHtml(layer.name)}" src="${asset.dataUrl}" style="${boxStyle(layer)}object-fit:${layer.fit}" />`;
  }
  return "";
}

/** Build the single self-contained document used for preview and commit. */
export function buildNanoBananaHtml(parsed) {
  const layers = parsed?.layers ?? [];
  const assets = parsed?.assets ?? {};
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent}</style></head><body>${layers
    .map((layer) => layerHtml(layer, assets))
    .join("")}</body></html>`;
}

/** Validate the reply and return what would be applied; performs no mutation. */
export function previewNanoBananaDesign({ parsed, engine }) {
  if (!engine) throw Object.assign(new Error("Editor is not ready"), { code: "editorMissing" });
  const html = buildNanoBananaHtml(parsed);
  return {
    html,
    layerCount: parsed?.layers?.length ?? 0,
    textCount: (parsed?.layers ?? []).filter((layer) => layer.type === "text").length,
    shapeCount: (parsed?.layers ?? []).filter((layer) => layer.type === "shape" || layer.type === "svg").length,
    imageCount: (parsed?.layers ?? []).filter((layer) => layer.type === "image").length,
  };
}

/** Apply the preview as one editor transaction (one undo entry). */
export async function importNanoBananaDesign({ parsed, engine, node = null, title = "Nano Banana design", canCommit = () => true }) {
  const preview = previewNanoBananaDesign({ parsed, engine });
  const history = engine?.historyApi ?? engine;
  const grouped = typeof history?.beginBatch === "function" && typeof history?.endBatch === "function" && typeof history?.commit === "function";
  const imageLayers = (parsed?.layers ?? []).filter((layer) => layer.type === "image");
  const htmlLayers = (parsed?.layers ?? []).filter((layer) => layer.type !== "image");
  if (grouped) history.beginBatch();
  try {
    if (htmlLayers.length) {
      await importGeneratedDesign({
        result: { html: buildNanoBananaHtml({ ...parsed, layers: htmlLayers }) },
        engine,
        node,
        title,
        canCommit,
      });
    }
    for (const layer of imageLayers) {
      if (!canCommit()) throw Object.assign(new Error("Editor changed"), { code: "editorChanged" });
      const inserted = await engine.insertImage?.(parsed.assets[layer.assetId].dataUrl);
      if (!inserted) throw Object.assign(new Error("Image insertion failed"), { code: "imageInsertFailed" });
      if ((layer.x || layer.y) && inserted.id) engine.updateNode?.(inserted.id, { x: layer.x, y: layer.y });
    }
  } catch (error) {
    if (grouped) {
      history.endBatch();
      // Keep a partial import undoable instead of leaving unrecorded changes.
      history.commit(`${title} (partial)`);
    }
    throw error;
  }
  if (grouped) {
    history.endBatch();
    history.commit(title);
  }
  return { ...preview, grouped };
}
