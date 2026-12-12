import { cloneNodeForDuplicate, remapDuplicateReferences } from "./node-duplicate.js";
import { isReadableNode } from "./scene_model_serialization.js";
import { insertionTarget } from "./frame-target.js";
import { groupBlockInsertIndex, withNodes } from "./doc_ops_nodes.js";

/** Reject ambiguous IDs and broken geometry before cloning or committing any layer. */
export function validLayerBatch(nodes) {
  if (!Array.isArray(nodes) || !nodes.length) return false;
  const parents = new Map();
  try {
    for (const node of nodes) {
      if (!isReadableNode(node) || !node.id.trim() || parents.has(node.id)) return false;
      parents.set(node.id, node.parentId);
    }
  } catch {
    // The document reader throws for malformed canvas instances.
    return false;
  }
  const checked = new Set();
  for (const id of parents.keys()) {
    const path = new Set();
    for (let current = id; parents.has(current) && !checked.has(current); current = parents.get(current)) {
      if (path.has(current)) return false;
      path.add(current);
    }
    for (const current of path) checked.add(current);
  }
  return true;
}

/** Keep pasted parent blocks contiguous without running a full insertion per layer. */
function insertBlocks(doc, copies) {
  const byId = new Map(copies.map(copy => [copy.id, copy]));
  const positions = new Map(), blocks = new Map();
  for (const copy of copies) {
    let root = copy;
    const seen = new Set([copy.id]);
    while (byId.has(root.parentId) && !seen.has(root.parentId)) {
      seen.add(root.parentId); root = byId.get(root.parentId);
    }
    const owner = root.parentId ?? null;
    if (!positions.has(owner)) {
      const at = groupBlockInsertIndex(doc, root);
      positions.set(owner, at < 0 ? doc.nodes.length : at);
    }
    const index = positions.get(owner), block = blocks.get(index) ?? [];
    block.push(copy); blocks.set(index, block);
  }
  const nodes = [];
  for (let index = 0; index <= doc.nodes.length; index++) {
    for (const copy of blocks.get(index) ?? []) nodes.push(copy);
    if (index < doc.nodes.length) nodes.push(doc.nodes[index]);
  }
  return withNodes(doc, nodes);
}

/**
 * Only explicit destination Frames replace ownership; copied descendants keep
 * their own.
 *
 * `inPlace` is Figma's ⇧⌘V: the copy keeps the original coordinates instead of
 * being centred on the destination Frame or the viewport.
 */
export function pasteLayerNodes(doc, clipboard, selectedIds, viewportCenter, { inPlace = false, sameEditor = true } = {}) {
  if (!validLayerBatch(clipboard?.nodes)) return null;
  const sameCanvas = sameEditor && Boolean(doc.canvasId && doc.canvasId === clipboard.sourceCanvasId);
  const excluded = sameCanvas ? new Set(clipboard.nodes.map(node => node.id)) : undefined;
  const target = insertionTarget(doc, null, selectedIds, excluded);
  const center = target.point ?? viewportCenter;
  const bounds = clipboard.nodes.reduce((b, n) => ({ minX: Math.min(b.minX, n.x ?? 0),
    minY: Math.min(b.minY, n.y ?? 0), maxX: Math.max(b.maxX, (n.x ?? 0) + (n.width ?? 0)),
    maxY: Math.max(b.maxY, (n.y ?? 0) + (n.height ?? 0)) }),
  { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const dx = inPlace ? 0 : Number.isFinite(center?.x) ? center.x - (bounds.minX + bounds.maxX) / 2 : 20;
  const dy = inPlace ? 0 : Number.isFinite(center?.y) ? center.y - (bounds.minY + bounds.maxY) / 2 : 20;
  const existing = new Map(doc.nodes.map(node => [node.id, node]));
  const copiesById = new Map(clipboard.nodes.map(node => [node.id, {
    ...cloneNodeForDuplicate(node), x: (node.x ?? 0) + dx, y: (node.y ?? 0) + dy,
  }]));
  for (const original of clipboard.nodes) {
    const copy = copiesById.get(original.id);
    const externalParent = !copiesById.has(original.parentId);
    // Remap source links before attaching a destination ID from another namespace.
    remapDuplicateReferences(copy, copiesById);
    if (externalParent) {
      copy.parentId = target.frame?.id ?? (sameCanvas && existing.has(original.parentId) ? original.parentId : null);
    }
    if (original.clipTo && !copiesById.has(original.clipTo)) {
      const base = existing.get(copy.clipTo);
      if (!sameCanvas || !base || (base.parentId ?? null) !== (copy.parentId ?? null)) copy.clipTo = null;
    }
  }
  const copies = [...copiesById.values()], copiedIds = new Set(copies.map(copy => copy.id));
  return { doc: insertBlocks(doc, copies), selectedIds: copies
    .filter(copy => !copiedIds.has(copy.parentId)).map(copy => copy.id) };
}
