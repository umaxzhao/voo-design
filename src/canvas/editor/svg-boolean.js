import { booleanContours, booleanOutlineNode } from "./boolean-outline.js";
import { pathData, shapeAttributes } from "./editor_svg_shapes.js";

/**
 * Whether the merged outline can be rebuilt as a boolean on reimport.
 *
 * Only a two-ring subtract mask maps exactly onto one boolean operation
 * (outer minus hole). Nested even-odd rings would need a source tree, so they
 * stay a plain path and keep the loss warning.
 */
export function booleanOutlineRoundtrips(node) {
  if (!(node?.maskBase && node?.operation === "subtract")) return false;
  return booleanContours(node).length === 2;
}

/** Stroke the merged boundary, never each overlapping operand separately. */
export function booleanNodeMarkup(node, idOf) {
  const outline = booleanOutlineNode(node);
  if (!outline.points.length) return [];
  // The outline alone loses the boolean identity on reimport; tag the cases
  // the importer can rebuild exactly.
  const identity = booleanOutlineRoundtrips(node)
    ? ' data-voo-boolean="subtract"'
    : "";
  return [`<path d="${pathData(outline)}" ${shapeAttributes(outline, idOf)}${identity}/>`];
}
