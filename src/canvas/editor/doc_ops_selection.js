import {
  NODE_KIND,
  isGroupNode,
  isHiddenByGroup,
  isLockedByGroup,
} from "./scene_model.js";
import { nodeAABB, rectsIntersect, toNodeLocal } from "./scene_geometry.js";
import { hasEllipseArc } from "./ellipse_arc.js";
import { isDeformed } from "./scene_state_contract.js";

function ellipseIntersectsMarquee(node, rect, localCorners) {
  const rx = node.width / 2;
  const ry = node.height / 2;
  const cx = node.x + rx;
  const cy = node.y + ry;
  if (cx >= rect.x && cx <= rect.x + rect.width && cy >= rect.y && cy <= rect.y + rect.height) {
    return true;
  }

  // Map the ellipse to a unit disk. With its center outside the marquee,
  // the shapes intersect exactly when one of the marquee's edges meets the disk.
  const corners = localCorners.map(({ x, y }) => ({ x: (x - rx) / rx, y: (y - ry) / ry }));
  return corners.some((start, i) => {
    const end = corners[(i + 1) % corners.length];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(start.x * dx + start.y * dy) / lengthSquared));
    const nearestX = start.x + t * dx;
    const nearestY = start.y + t * dy;
    return nearestX * nearestX + nearestY * nearestY <= 1 + 8 * Number.EPSILON;
  });
}

function nodeIntersectsMarquee(node, rect) {
  if (node.kind === NODE_KIND.ELLIPSE && (node.width <= 0 || node.height <= 0)) return false;
  if (!rectsIntersect(nodeAABB(node), rect)) return false;
  if (!((node.rotation ?? 0) || (node.shear ?? 0))) return true;

  const c1 = toNodeLocal(node, { x: rect.x, y: rect.y });
  const c2 = toNodeLocal(node, { x: rect.x + rect.width, y: rect.y });
  const c3 = toNodeLocal(node, {
    x: rect.x + rect.width,
    y: rect.y + rect.height,
  });
  const c4 = toNodeLocal(node, { x: rect.x, y: rect.y + rect.height });

  if (node.kind === NODE_KIND.ELLIPSE && !node.perspectiveQuad && !isDeformed(node)) {
    // Center/outside strokes (and stroked arcs) can paint beyond the fill ellipse.
    // Keep the existing box hit area for those layers.
    const extendsPastFill = node.stroke && node.strokeWidth > 0 &&
      (hasEllipseArc(node) || (node.strokeAlign ?? "inside") !== "inside");
    if (!extendsPastFill) return ellipseIntersectsMarquee(node, rect, [c1, c2, c3, c4]);
  }

  const minX = Math.min(c1.x, c2.x, c3.x, c4.x);
  const maxX = Math.max(c1.x, c2.x, c3.x, c4.x);
  const minY = Math.min(c1.y, c2.y, c3.y, c4.y);
  const maxY = Math.max(c1.y, c2.y, c3.y, c4.y);

  return maxX >= 0 && minX <= node.width && maxY >= 0 && minY <= node.height;
}

/**
 * The nodes a marquee drag picks up, in document order.
 *
 * Touching counts, not containing: a marquee that only clips a corner selects
 * the node. That is what every editor does, and it is what makes a quick drag
 * across a row of shapes pick up the whole row instead of quietly missing the
 * ones whose far edge fell outside the box.
 *
 * Refine rotated bounds in local coordinates. Eligible affine ellipses use
 * their curved perimeter so empty corners stay outside the marquee.
 * Locked and hidden nodes are not selectable and never appear.
 */
export function nodesWithin(doc, rect, { spatialIndex = null } = {}) {
  if (!rect || !doc?.nodes || doc.nodes.length === 0) return [];

  const index = spatialIndex ?? doc.spatialIndex ?? doc._spatialIndex;
  if (index) {
    const box = {
      minX: rect.x,
      minY: rect.y,
      maxX: rect.x + rect.width,
      maxY: rect.y + rect.height,
    };
    const candidates = index.search(box);
    if (candidates.length === 0) return [];

    const candidateIdSet = new Set(candidates.map((c) => c.id));
    if (candidates.length < 100 && doc.nodes.length > 200) {
      const candidateNodes = [];
      for (let i = 0; i < doc.nodes.length; i += 1) {
        const node = doc.nodes[i];
        if (candidateIdSet.has(node.id)) {
          candidateNodes.push(node);
          if (candidateNodes.length === candidateIdSet.size) break;
        }
      }
      return candidateNodes.filter((node) => {
        if (isGroupNode(node) || node.kind === NODE_KIND.ADJUSTMENT) return false;
        if (node.visible === false || node.locked) return false;
        if (isHiddenByGroup(doc, node) || isLockedByGroup(doc, node)) return false;
        return nodeIntersectsMarquee(node, rect);
      });
    }

    return doc.nodes.filter((node) => {
      if (!candidateIdSet.has(node.id)) return false;
      if (isGroupNode(node) || node.kind === NODE_KIND.ADJUSTMENT) return false;
      if (node.visible === false || node.locked) return false;
      if (isHiddenByGroup(doc, node) || isLockedByGroup(doc, node)) return false;
      return nodeIntersectsMarquee(node, rect);
    });
  }

  return doc.nodes.filter((node) => {
    if (isGroupNode(node) || node.kind === NODE_KIND.ADJUSTMENT) return false;
    if (node.visible === false || node.locked) return false;
    if (isHiddenByGroup(doc, node) || isLockedByGroup(doc, node)) return false;
    return nodeIntersectsMarquee(node, rect);
  });
}
