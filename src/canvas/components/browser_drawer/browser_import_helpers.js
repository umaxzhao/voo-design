/**
 * Converts extracted HTML from the browser drawer into VOO canvas nodes
 * and inserts them into the active document with non-overlapping layout.
 */

import { useDesignStore } from "../../../store/design_store.js";

export function getActiveEditor() {
  if (typeof window === "undefined") return null;
  return window.__vooEditor || Object.values(window.__vooEditors || {})[0] || null;
}

/**
 * Calculates a non-overlapping coordinate (x, y) to place newly imported content.
 */
export function findSafePlacement(doc, width = 800) {
  if (!doc?.nodes || doc.nodes.length === 0) {
    return { x: 80, y: 80 };
  }
  let maxRight = 0;
  let minY = 80;

  for (const node of doc.nodes) {
    if (!node.parentId) {
      const right = (node.x || 0) + (node.width || 0);
      if (right > maxRight) maxRight = right;
    }
  }

  return {
    x: Math.max(80, maxRight + 80),
    y: minY,
  };
}

/**
 * Imports an HTML string or element snapshot into the active VOO canvas.
 *
 * @param {Object} options
 * @param {string} options.html - Raw or styled HTML snippet
 * @param {number} [options.width=1080] - Preferred width
 * @param {number} [options.height=900] - Preferred height
 * @param {string} [options.title="Imported Web Element"] - Layer / Frame label
 * @returns {Promise<{ success: boolean, count?: number, rootId?: string, error?: string }>}
 */
export async function importHtmlSnippetToCanvas({
  html,
  width = 1080,
  height = 900,
  title = "Imported Web Element",
  isFullPage = false,
  backgroundColor = null,
  targetEditor = null,
  canCommit = () => true,
}) {
  if (!html || typeof html !== "string" || !html.trim()) {
    return { success: false, error: "No HTML content provided to import." };
  }

  const { prepareImportTargetProject } = await import("./browser_import_target.js");
  const editorTarget = targetEditor
    ? { editor: targetEditor, doc: targetEditor.getDocument() }
    : await prepareImportTargetProject(title);
  const { editor, doc: currentDoc } = editorTarget;
  const placement = editorTarget.placement ?? findSafePlacement(currentDoc);

  try {
    // Keep fonts and scene engines deferred until an actual import operation.
    const { incrementalHtmlToDocument } = await import("../../editor/html_import.js");
    // The root background lands on the imported group/frame; the current
    // document's page background and existing nodes are never overwritten.
    const parsed = incrementalHtmlToDocument(html, {
      width: Math.max(100, Math.min(3840, width)),
      height: Math.max(100, Math.min(8192, height)),
      rootBackgroundOnGroup: true,
    });

    if (!parsed?.doc?.nodes || parsed.doc.nodes.length === 0) {
      return { success: false, error: "HTML parser generated 0 canvas nodes." };
    }

    // Identify the root imported node (or create an enclosing frame if multiple roots)
    const newNodes = parsed.doc.nodes;
    const rootNodes = newNodes.filter((n) => !n.parentId);

    // Calculate bounding box of the imported root nodes
    let minImportX = Infinity;
    let minImportY = Infinity;
    for (const n of newNodes) {
      if (n.x < minImportX) minImportX = n.x;
      if (n.y < minImportY) minImportY = n.y;
    }
    if (!Number.isFinite(minImportX)) minImportX = 0;
    if (!Number.isFinite(minImportY)) minImportY = 0;

    const deltaX = placement.x - minImportX;
    const deltaY = placement.y - minImportY;

    // Shift all imported nodes to the safe target canvas coordinates
    for (const node of newNodes) {
      node.x = Math.round((node.x || 0) + deltaX);
      node.y = Math.round((node.y || 0) + deltaY);
    }

    let finalNodes = newNodes;
    let selectedRootIds = [];

    if (isFullPage) {
      // Must be enclosed in a top-level Frame (isFrame: true) with the page's exact width and scrollHeight
      const { createGroupNode } = await import("../../editor/scene_model_groups.js");
      const frameNode = {
        ...createGroupNode({
          x: placement.x,
          y: placement.y,
          width: Math.round(width),
          height: Math.round(height),
          parentId: null,
        }),
        isFrame: true,
        name: title,
        clipTo: true,
        ...(backgroundColor ? { fill: backgroundColor } : {}),
      };

      // Reparent all previous root nodes into this Frame
      for (const n of rootNodes) {
        n.parentId = frameNode.id;
      }
      finalNodes = [frameNode, ...newNodes];
      selectedRootIds = [frameNode.id];
    } else {
      // Assign meaningful name to the topmost container
      if (rootNodes.length === 1) {
        rootNodes[0].name = `Web: ${title}`;
      }
      selectedRootIds = rootNodes.map((n) => n.id);
    }

    // Automatically trigger font loading for any custom WebFonts referenced in the imported text nodes
    try {
      const { ensureFontLoaded } = await import("../../editor/font_loader.js");
      const fontFamilies = new Set();
      for (const node of newNodes) {
        if (node.kind === "text" && node.fontFamily) {
          fontFamilies.add(node.fontFamily);
        }
      }
      for (const family of fontFamilies) {
        void ensureFontLoaded(family);
      }
    } catch {
      // Font loader may be absent in pure headless/unit environments
    }
    if (!canCommit()) return { success: false, error: "editorChanged" };
    const latestDoc = targetEditor ? editor.getDocument() : currentDoc;
    const combinedNodes = [...(latestDoc.nodes || []), ...finalNodes];
    const nextDoc = {
      ...latestDoc,
      nodes: combinedNodes,
    };

    if (typeof editor.setDoc === "function") {
      editor.setDoc(nextDoc, { name: `Import: ${title}` });
    } else if (typeof editor.setDocument === "function") {
      editor.setDocument(nextDoc, { name: `Import: ${title}` });
    }

    // Select the imported root layer(s)
    if (selectedRootIds.length > 0 && typeof editor.selectExactly === "function") {
      editor.selectExactly(selectedRootIds);
    }

    return {
      success: true,
      count: finalNodes.length,
      rootId: selectedRootIds[0],
      title,
    };
  } catch (err) {
    console.error("[VOO Browser Import Error]", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
