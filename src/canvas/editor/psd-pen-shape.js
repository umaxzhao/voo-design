import { isDefaultAdjustments } from "./scene_model_core.js";
import { penAnchorsInDocument } from "./editor_pen_math.js";

function linkedPsdKnot(point) {
  const source = point.psdLinkedHandles;
  if (!source) return false;
  const [ix, iy] = point.in ?? [0, 0], [ox, oy] = point.out ?? [0, 0];
  // Preserve the original PSD record even for collapsed or quantized handles.
  if (ix === source[0] && iy === source[1] && ox === source[2] && oy === source[3]) return true;
  // Edited handles still share one tangent when they point in opposite directions.
  return ix * ox + iy * oy < 0 &&
    Math.abs(ix * oy - iy * ox) <= 1e-7 * Math.hypot(ix, iy) * Math.hypot(ox, oy);
}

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
  for (const [index, { x, y, in: incoming, out: outgoing }] of penAnchorsInDocument(node).entries()) {
    const [ix, iy] = incoming ?? [0, 0], [ox, oy] = outgoing ?? [0, 0];
    const coords = [x + ix, y + iy, x, y, x + ox, y + oy];
    // ag-psd writes signed 8.24 fractions of the document edge into each knot.
    if (!coords.every((v, i) => Number.isFinite(v) && v >= -128 * (i % 2 ? doc.height : doc.width) &&
        v < 128 * (i % 2 ? doc.height : doc.width))) return null;
    knots.push({ linked: linkedPsdKnot(points[index]), points: coords });
  }
  return {
    vectorFill: { type: "color", color: { r, g, b } },
    vectorMask: { paths: [{ open: false, operation: "combine", fillRule: node.fillRule === "nonzero" ? "non-zero" : "even-odd", knots }] },
  };
}
