import { isCustomBlendMode } from "./blend_math.js";
import { groupChildren } from "./scene_model_groups.js";
import { isFrameSelectionBoundary } from "./frame-selection-unit.js";
import { clippingBitmapBounds } from "./painted-node-bounds.js";
import { boundedNodePaint } from "./render-container-opacity.js";

const cached = new WeakMap();
const clippedKinds = new Set(["group", "rect", "ellipse", "path", "text", "image"]);

function resolveBounds(doc) {
  const nodes = doc.nodes;
  const frame = nodes.find(node => !node.parentId);
  if (!isFrameSelectionBoundary(frame) || frame.kind !== "group" || frame.visible === false ||
      frame.clipContent === false || frame.rotation || frame.shear || frame.effectiveLocal ||
      !(frame.width > 0 && frame.height > 0)) return null;

  // The frame's own fill and stroke paint outside its children's clip.
  const bounds = boundedNodePaint(frame);
  if (!bounds || ![bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height,
    frame.x, frame.y, frame.x + frame.width, frame.y + frame.height].every(Number.isFinite) ||
    bounds.x > frame.x || bounds.y > frame.y ||
    bounds.x + bounds.width < frame.x + frame.width || bounds.y + bounds.height < frame.y + frame.height) return null;

  const byId = new Map();
  const masks = new Set();
  for (const node of nodes) {
    if (!node.id || byId.has(node.id) || !clippedKinds.has(node.kind) || isCustomBlendMode(node.blendMode) ||
        (node.kind === "group" && node.layerBlur > 0)) return null;
    byId.set(node.id, node);
    if (node.clipTo) masks.add(node.clipTo);
  }

  // Unique IDs and parent links form a tree below the frame. Unreachable
  // rows (second roots, orphans or cycles) cannot share its ancestor clip.
  const groups = [frame];
  let covered = 1;
  while (groups.length) {
    for (const child of groupChildren(doc, groups.pop().id)) {
      covered++;
      if (child.kind === "group") groups.push(child);
    }
  }
  if (covered !== nodes.length) return null;

  // Mask chains are stamped from integer world-space bitmaps without an outer
  // clip. Require the entire possible stamp, including rounding, to fit.
  for (const id of masks) {
    const base = byId.get(id);
    if (!base) return null;
    const mask = clippingBitmapBounds(base);
    if (!(mask.x >= bounds.x && mask.y >= bounds.y && mask.x + mask.width <= bounds.x + bounds.width &&
      mask.y + mask.height <= bounds.y + bounds.height)) return null;
  }
  return bounds;
}

/** World bounds of all artwork on a supported transparent free-canvas layer pass. */
export function clippedArtworkBounds(doc) {
  if (!doc?.isCanvasRoot || !doc.nodes) return null;
  if (!cached.has(doc.nodes)) cached.set(doc.nodes, resolveBounds(doc));
  return cached.get(doc.nodes);
}
