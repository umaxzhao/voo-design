import { NODE_KIND } from "./scene_doc_factory.js";

/** Sections are top-level Figma-style containers above Frames (e.g. storyboards, flows). */
export function isSectionNode(node) {
  return Boolean(node && (node.isSection || node.containerType === "section" || node.kind === "section"));
}

/** Frames and Sections own a selectable surface; their contents remain independently editable. */
export function isFrameSelectionBoundary(node) {
  return Boolean(node && (isSectionNode(node) || node.isFrame || node.frame || node.containerType === "frame" || node.kind === "frame"));
}

const indexes = new WeakMap();
function indexedNodes(nodes) {
  const cached = indexes.get(nodes);
  if (cached?.length === nodes.length) return cached.byId;
  const byId = new Map();
  for (const node of nodes) if (!byId.has(node.id)) byId.set(node.id, node);
  indexes.set(nodes, { length: nodes.length, byId });
  return byId;
}

function ancestorChain(doc, node) {
  const byId = indexedNodes(doc?.nodes ?? []);
  const leafToRoot = [];
  const seen = new Set();
  let current = node;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    leafToRoot.push(current);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  return leafToRoot.reverse();
}

function outermostOf(doc, node, chain) {
  return chain.find(isFrameSelectionBoundary) ?? frameSelectionUnit(doc, node);
}

/**
 * A click selects what is actually painted under the pointer: the visible
 * child (or its ordinary group unit) before the Frame that contains it. A
 * Frame is selected only when the pointer lands on its empty surface or its
 * border, where hit testing returns the Frame itself. Double-click still
 * walks outward/inward through `canvasDrillTarget`.
 */
export function canvasClickTarget(doc, node, { selectedIds = [], selectedGroupId = null, isolationGroupId = null } = {}) {
  if (!node) return null;
  const chain = ancestorChain(doc, node);
  if (isolationGroupId) {
    // Inside an isolated group the clickable unit is the direct child, not
    // the group again: otherwise every click selects the whole group.
    const isolated = chain.findIndex(item => item.id === isolationGroupId);
    if (isolated >= 0 && chain[isolated + 1]) return chain[isolated + 1];
  }
  if (selectedGroupId && chain.some(item => item.id === selectedGroupId)) {
    return chain.find(item => item.id === selectedGroupId);
  }
  const selected = new Set(selectedIds);
  // Group selection also lists the members, so the shallowest selected
  // ancestor is the unit the user is actually dragging.
  const unit = chain.find((item) => selected.has(item.id));
  if (unit) return unit;
  return frameSelectionUnit(doc, node);
}

/** One double-click moves one step from the current selection toward `node`. */
export function canvasDrillTarget(doc, node, { selectedIds = [], selectedGroupId = null } = {}) {
  if (!node) return null;
  const chain = ancestorChain(doc, node);
  const selected = new Set(selectedIds);
  let deepest = selectedGroupId ? chain.findIndex(item => item.id === selectedGroupId) : -1;
  if (deepest < 0) chain.forEach((item, index) => { if (selected.has(item.id)) deepest = index; });
  if (deepest < 0) {
    const outer = outermostOf(doc, node, chain);
    return outer.id === node.id ? { action: "edit", node } : { action: "select", node: outer };
  }
  if (deepest >= chain.length - 1) return { action: "edit", node: chain[deepest] };
  return { action: "select", node: chain[deepest + 1] };
}

/** Promote ordinary groups/booleans, stopping before the nearest Frame. */
export function frameSelectionUnit(doc, node) {
  if (!node) return null;
  const byId = indexedNodes(doc.nodes);
  const seen = new Set([node.id]);
  let current = node;
  while (current.parentId) {
    if (seen.has(current.parentId)) return node;
    seen.add(current.parentId);
    const parent = byId.get(current.parentId);
    if (isFrameSelectionBoundary(parent)) break;
    if (!parent || ![NODE_KIND.GROUP, NODE_KIND.BOOLEAN].includes(parent.kind)) return node;
    current = parent;
  }
  return current;
}
