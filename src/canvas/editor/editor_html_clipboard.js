// Clipboard bridge for HTML/CSS handoff, including persisted image assets.

import { getImageBlobMap, getImageDataUrls } from "../store/db.js";
import { documentToHtml } from "./editor_html_export.js";

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function buildEditorHtml(
  doc,
  { selectedIds = null, engine = null, resolveCanvas = null, signal } = {},
) {
  if (!doc) throw new Error("html-export-no-document");

  const nodes = new Set();
  const visited = new Set();
  function collect(canvas) {
    if (!canvas || visited.has(canvas)) return;
    visited.add(canvas);
    for (const node of canvas.nodes ?? []) {
      nodes.add(node);
      if (node.kind === "canvasInstance" && node.sourceCanvasId) {
        collect(resolveCanvas?.(node.sourceCanvasId));
      }
    }
  }
  collect(doc);
  const imageIds = [...new Set(Array.from(nodes, (node) => node.imageId).filter(Boolean))];
  const blobs =
    imageIds.length > 0 ? await getImageBlobMap(imageIds) : new Map();
  const sources = new Map();
  const sizes = new Map();
  await Promise.all(
    [...blobs].map(async ([imageId, blob]) => {
      sources.set(imageId, await blobToDataUrl(blob));
      if (typeof createImageBitmap !== "function") return;
      try {
        const bitmap = await createImageBitmap(blob);
        sizes.set(imageId, { width: bitmap.width, height: bitmap.height });
        bitmap.close();
      } catch {
        // The browser can still display some types that cannot be decoded to a bitmap.
      }
    }),
  );
  const videoIds = [...nodes].filter(node => node.kind === "video" && node.assetId).map(node => node.assetId);
  const videos = await getImageDataUrls([...new Set(videoIds)]);
  signal?.throwIfAborted();
  const ownNodes = new Set(doc.nodes);
  return documentToHtml(doc, {
    resolveCanvas,
    videoSourceOf: node => videos.get(node.assetId) ?? node.src,
    selectedIds,
    imageSourceOf: (node) => {
      const hasAdjustments = Boolean(node.adjustments && Object.keys(node.adjustments).length > 0);
      const hasMask = Boolean(node.maskId);
      if (ownNodes.has(node) && (hasAdjustments || hasMask) && typeof engine?.exportNodePng === "function") {
        const baked = engine.exportNodePng(node.id, { uncropped: true }) ?? engine.exportNodePng(node.id);
        if (baked) return baked;
      }
      return sources.get(node.imageId) ?? node.src;
    },
    imageSizeOf: (node) => sizes.get(node.imageId) ?? null,
  });
}

export async function copyEditorHtml(engine, selectedOnly = false) {
  if (!navigator.clipboard?.writeText)
    throw new Error("html-export-no-clipboard");
  const html = await buildEditorHtml(engine.getDocument?.(), {
    selectedIds: selectedOnly ? engine.getSelectedIds?.() : null,
    engine,
  });
  await navigator.clipboard.writeText(html);
  return html;
}
