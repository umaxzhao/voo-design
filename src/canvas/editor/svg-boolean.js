import { booleanContours, booleanOutlineNode } from "./boolean-outline.js";
import { pathData, shapeAttributes } from "./editor_svg_shapes.js";

/** Ray casting for one point against a closed ring. */
function pointInRing(point, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index];
    const b = ring[previous];
    if ((a.y > b.y) !== (b.y > a.y) &&
        point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Whether one ring is nested inside another. Merged boolean rings never cross;
 * they may touch, so the majority of the inner ring's vertices decide.
 */
function ringInside(inner, outer) {
  let inside = 0;
  for (const point of inner) if (pointInRing(point, outer)) inside += 1;
  return inside * 2 > inner.length;
}

/**
 * Rings in containment-tree pre-order with their nesting depth. A boolean
 * chain is left-associative, so a ring's whole subtree (its holes and their
 * islands) must be applied before the next sibling; ordering by depth alone
 * would interleave siblings and turn a sibling hole into a filled shape.
 */
export function orderRingsForChain(rings) {
  const depth = rings.map((ring, index) =>
    rings.reduce(
      (count, other, otherIndex) =>
        otherIndex !== index && ringInside(ring, other) ? count + 1 : count,
      0,
    ),
  );
  const parent = rings.map((_, index) => {
    let closest = -1;
    rings.forEach((other, otherIndex) => {
      if (otherIndex !== index && ringInside(rings[index], other) &&
          (closest < 0 || depth[otherIndex] > depth[closest])) {
        closest = otherIndex;
      }
    });
    return closest;
  });
  const children = rings.map(() => []);
  const roots = [];
  rings.forEach((_, index) => {
    if (parent[index] < 0) roots.push(index);
    else children[parent[index]].push(index);
  });
  const ordered = [];
  const visit = (index) => {
    ordered.push({ ring: rings[index], depth: depth[index] });
    for (const child of children[index]) visit(child);
  };
  for (const root of roots) visit(root);
  return ordered;
}

/**
 * The even-odd outline as a left-associative boolean chain: pre-order rings,
 * subtracting odd depths and unioning even ones. The rings of a merged
 * boolean result never cross, so the containment parity reproduces the fill.
 */
export function booleanRingChain(node) {
  const rings = booleanContours(node);
  if (rings.length < 2) return null;
  const ordered = orderRingsForChain(rings);
  // Coincident or crossing rings can form a containment cycle; the chain
  // would drop rings, so keep the outline as a path and its loss warning.
  if (ordered.length !== rings.length) return null;
  return {
    rings: ordered.map((entry) => entry.ring),
    operations: ordered
      .slice(1)
      .map((entry) => (entry.depth % 2 === 1 ? "subtract" : "union")),
  };
}

/**
 * Whether the merged outline can be rebuilt as a boolean on reimport.
 * The operation sequence travels in `data-voo-boolean`, so any ring count the
 * boolean model can nest is representable.
 */
export function booleanOutlineRoundtrips(node) {
  return Boolean(booleanRingChain(node));
}

/** Stroke the merged boundary, never each overlapping operand separately. */
export function booleanNodeMarkup(node, idOf) {
  const outline = booleanOutlineNode(node);
  if (!outline.points.length) return [];
  // The outline alone loses the boolean identity on reimport; the operation
  // sequence lets the importer rebuild the same even-odd chain. Subpaths are
  // written in chain order so the tag and the rings stay aligned.
  const chain = booleanRingChain(node);
  if (chain) {
    outline.points = chain.rings.flatMap((ring) =>
      ring.map((point, index) => ({
        x: point.x,
        y: point.y,
        close: index === ring.length - 1,
      })),
    );
  }
  const identity = chain
    ? ` data-voo-boolean="${chain.operations.join(",")}"`
    : "";
  return [`<path d="${pathData(outline)}" ${shapeAttributes(outline, idOf)}${identity}/>`];
}
