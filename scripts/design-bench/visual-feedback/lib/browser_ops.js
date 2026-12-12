/**
 * Functions that execute inside the real editor page.
 *
 * Playwright serialises each function's source, so every function here is
 * self-contained: it may only use `window.__vooEditor`, `document` and dynamic
 * imports of the app's own modules. Dynamic imports make the prototype run the
 * real product code (revision token, canvas tool executors) rather than a copy.
 */

/** Builds the synthetic Chinese product design through the editor's drawing API. */
export async function seedDesign(spec) {
  const editor = window.__vooEditor;
  if (!editor) throw new Error("editor unavailable");
  const frame = spec.frame ?? {};
  if (frame.width && frame.height) editor.setDocumentSize(frame.width, frame.height, { scaleMode: "width" });
  if (frame.background) editor.setDocumentBackgroundColor(frame.background);

  const ids = {};
  for (const item of spec.nodes ?? []) {
    let node = null;
    if (item.kind === "frame") {
      node = editor.addFrameAt({ x: item.x, y: item.y }, {
        width: item.width,
        height: item.height,
        fill: item.fill,
        name: item.name,
        intoFrame: Boolean(item.parent),
      });
      if (item.clipContent !== undefined) editor.updateNode(node.id, { clipContent: item.clipContent });
    } else if (item.kind === "rect") {
      node = editor.addRectAt({ x: item.x, y: item.y }, {
        fill: item.fill,
        intoFrame: Boolean(item.parent),
      });
      editor.updateNode(node.id, {
        width: item.width,
        height: item.height,
        ...(item.cornerRadius ? { cornerRadius: item.cornerRadius } : {}),
      });
    } else if (item.kind === "text") {
      node = editor.addTextAt({ x: item.x, y: item.y }, item.text, {
        fill: item.fill,
        intoFrame: Boolean(item.parent),
      });
      editor.updateNode(node.id, {
        fontSize: item.fontSize,
        ...(item.boxWidth ? { boxWidth: item.boxWidth } : {}),
      });
    } else {
      throw new Error(`unsupported fixture kind: ${item.kind}`);
    }
    if (!node?.id) throw new Error(`fixture node did not return an id: ${item.key}`);
    ids[item.key] = node.id;
    if (item.name && item.kind !== "frame") editor.updateNode(node.id, { name: item.name });
    if (item.locked) editor.updateNode(node.id, { locked: true });
  }

  editor.select?.([]);
  editor.commitEditorDocument?.({ message: "VF: seed synthetic design" });
  if (document.fonts?.ready) await document.fonts.ready;
  editor.requestRender?.();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return ids;
}

/** The product's own revision token (same module the agent tools use). */
export async function readDesignRevision() {
  const { readDocumentRevision } = await import("/src/canvas/agent/document_revision.js");
  return readDocumentRevision(window.__vooEditor);
}

/** History + loaded fonts + a JSON-safe document snapshot. */
export async function readDesignState() {
  const editor = window.__vooEditor;
  const doc = editor.getDocument();
  const entries = editor.getHistoryEntries?.() ?? [];
  const index = editor.getCurrentHistoryIndex?.() ?? -1;
  const nodes = (doc.nodes ?? []).map(node => ({
    id: node.id,
    name: node.name ?? null,
    kind: node.kind ?? null,
    parentId: node.parentId ?? null,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    fill: node.fill ?? null,
    opacity: node.opacity ?? 1,
    visible: node.visible !== false,
    locked: Boolean(node.locked),
    clipContent: node.clipContent ?? null,
    text: node.text ?? null,
    fontSize: node.fontSize ?? null,
    boxWidth: node.boxWidth ?? 0,
  }));
  const fonts = document.fonts
    ? [...document.fonts].filter(face => face.status === "loaded").map(face => ({ family: face.family, weight: face.weight, style: face.style }))
    : [];
  return {
    width: doc.width,
    height: doc.height,
    backgroundColor: doc.backgroundColor ?? null,
    nodes,
    history: { index, length: entries.length, entries: entries.map(entry => ({ id: entry.id, label: entry.label ?? null })) },
    fonts,
    viewport: editor.getViewport?.() ?? null,
  };
}

/** Whole-canvas overview plus on-demand high-resolution crops of given layers. */
export async function captureDesign({ nodeIds = [], scale = 1 } = {}) {
  const editor = window.__vooEditor;
  const fullCanvas = editor.exportPngCanvas(scale);
  const crops = {};
  const cropSizes = {};
  for (const id of nodeIds) {
    const result = editor.exportSelectionPng([id]);
    if (!result) { cropSizes[id] = null; continue; }
    crops[id] = result.dataUrl;
    cropSizes[id] = { width: result.width, height: result.height, bounds: result.bounds };
  }
  return {
    full: fullCanvas ? fullCanvas.toDataURL("image/png") : null,
    fullSize: fullCanvas ? { width: fullCanvas.width, height: fullCanvas.height } : null,
    crops,
    cropSizes,
  };
}

/**
 * Runs one bounded edit through the real canvas tool executor, including its
 * revision guard, locked-layer refusal and node-not-found error.
 */
export async function applyCanvasEdit({ tool, nodeId, patch, revision }) {
  const { executeCanvasTool } = await import("/src/canvas/agent/canvas_tools.js");
  const { readDocumentRevision } = await import("/src/canvas/agent/document_revision.js");
  const editor = window.__vooEditor;
  const context = { editor, documentRevision: revision };
  try {
    const result = await executeCanvasTool(tool, { layerId: nodeId, patch }, context);
    return { ok: true, result, revisionAfter: readDocumentRevision(editor) };
  } catch (error) {
    return {
      ok: false,
      error: { code: error?.code ?? null, message: error?.message ?? String(error) },
      revisionAfter: readDocumentRevision(editor),
    };
  }
}

/** One-step undo through the editor's history. */
export async function undoOnce() {
  const editor = window.__vooEditor;
  const before = { index: editor.getCurrentHistoryIndex?.() ?? -1 };
  editor.undo();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { before, after: { index: editor.getCurrentHistoryIndex?.() ?? -1 } };
}

export async function setCanvasSize({ width, height }) {
  const editor = window.__vooEditor;
  editor.setDocumentSize(width, height, { scaleMode: "none" });
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { width: editor.getDocument().width, height: editor.getDocument().height };
}

/** High-resolution crop of the union of several layers, for model inspection. */
export async function captureRegion({ nodeIds, scale = 3 }) {
  const editor = window.__vooEditor;
  const result = editor.exportSelectionPng(nodeIds, { scale });
  if (!result) return null;
  return { dataUrl: result.dataUrl, width: result.width, height: result.height, bounds: result.bounds };
}
