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
  if (layer.type === "shape" && layer.kind === "rect") {
    return `<div style="${boxStyle(layer)}background:${layer.fill};border:${layer.strokeWidth}px solid ${layer.stroke}"></div>`;
  }
  if (layer.type === "shape" && layer.kind === "ellipse") {
    return `<div style="${boxStyle(layer)}background:${layer.fill};border:${layer.strokeWidth}px solid ${layer.stroke};border-radius:50%"></div>`;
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
  return importGeneratedDesign({
    result: { html: preview.html },
    engine,
    node,
    title,
    canCommit,
  });
}
