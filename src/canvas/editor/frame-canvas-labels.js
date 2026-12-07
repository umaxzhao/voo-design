import { isFrameSelectionBoundary, isSectionNode } from "./frame-selection-unit.js";

const labels = new WeakMap();

/** Returns only frames that do not live inside another frame on a canvas root. */
export function visibleCanvasFrameLabels(doc) {
  if (!doc?.isCanvasRoot || !Array.isArray(doc.nodes)) return [];
  const cached = labels.get(doc.nodes);
  if (cached?.length === doc.nodes.length) return cached.frames;

  const nodesById = new Map(doc.nodes.map((node) => [node.id, node]));
  const frames = doc.nodes.filter((node) => {
    if (!isFrameSelectionBoundary(node)) return false;

    const visited = new Set([node.id]);
    let ancestorId = node.parentId;
    while (ancestorId) {
      if (visited.has(ancestorId)) return false;
      visited.add(ancestorId);

      const ancestor = nodesById.get(ancestorId);
      if (!ancestor) break;
      if (isFrameSelectionBoundary(ancestor) && !isSectionNode(ancestor)) return false;
      ancestorId = ancestor.parentId;
    }
    return true;
  });
  labels.set(doc.nodes, { length: doc.nodes.length, frames });
  return frames;
}
