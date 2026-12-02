import { isDefaultAdjustments } from "./scene_model_core.js";
import { penAnchorsInDocument } from "./editor_pen_math.js";

/** Native solid RGB fill plus one closed cubic contour in PSD document coordinates. */
export function psdPenShapeDescriptor(node, doc) {
  if (node.kind !== "path" || !node.pen || !/^#[0-9a-f]{6}$/i.test(node.fill) ||
      (node.fillOpacity ?? 1) !== 1 || node.fillHidden || node.strokeWidth ||
      node.fills?.length || node.strokes?.length || node.rotation || node.shear || node.flipH || node.flipV ||
      node.maskBase || node.clipTo || node.maskId || node.perspectiveQuad || node.warpMesh ||
      node.layerBlur || node.backgroundBlur || node.shadow?.enabled || node.effects || node.noise || node.imageId || node.src ||
      (node.fillRule && !["evenodd", "nonzero"].includes(node.fillRule)) ||
      (node.fillBlendMode && node.fillBlendMode !== "source-over") ||
      (node.adjustments && !isDefaultAdjustments(node.adjustments))) return null;
  const points = node.points;
  if (!Array.isArray(points) || points.length < 2 || points.length > 65535 || !points.at(-1)?.close ||
      points.some((p, i) => !p || (p.close && i < points.length - 1) || (p.moveTo && i > 0))) return null;
  const [r, g, b] = node.fill.slice(1).match(/../g).map(s => parseInt(s, 16));
  const knots = [];
  for (const { x, y, in: incoming, out: outgoing } of penAnchorsInDocument(node)) {
    const [ix, iy] = incoming ?? [0, 0], [ox, oy] = outgoing ?? [0, 0];
    const coords = [x + ix, y + iy, x, y, x + ox, y + oy];
    // ag-psd writes signed 8.24 fractions of the document edge into each knot.
    if (!coords.every((v, i) => Number.isFinite(v) && v >= -128 * (i % 2 ? doc.height : doc.width) &&
        v < 128 * (i % 2 ? doc.height : doc.width))) return null;
    knots.push({ linked: false, points: coords });
  }
  return {
    vectorFill: { type: "color", color: { r, g, b } },
    vectorMask: { paths: [{ open: false, operation: "combine", fillRule: node.fillRule === "nonzero" ? "non-zero" : "even-odd", knots }] },
  };
}
