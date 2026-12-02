import { vectorToPenNode } from "./figma-path-nodes.js";

const SOLID_AND_LINEAR = new Set(["SOLID", "GRADIENT_LINEAR"]);

/**
 * A native region gradient maps a point in the full vector's normalized box
 * to gradient space. Map its linear ramp into the cropped pen layer's box.
 * Choose the ray perpendicular to the bands in document pixels, so a
 * non-square parent does not skew the direction of interpolation.
 */
function regionPaint(paint, vector, pen, box) {
  if (paint.type !== "GRADIENT_LINEAR") return paint;
  const m = paint.transform;
  if (!m || !vector.w || !vector.h) return paint;
  const gx = m.m00 / vector.w, gy = m.m01 / vector.h;
  const magnitude = gx * gx + gy * gy;
  if (!(magnitude > 0)) return paint;
  const t = gx * (pen.x - box.x + pen.width / 2) + gy * (pen.y - box.y + pen.height / 2) + m.m02;
  const dx = gx / (magnitude * pen.width), dy = gy / (magnitude * pen.height);
  return { ...paint, transform: {
    m00: dx, m10: dy, m01: 0, m11: 0, m02: 0.5 - t * dx, m12: 0.5 - t * dy,
  } };
}

/** Decode all styled regions before publishing any children. */
export function figmaVectorRegions(node, box, ctx) {
  const raw = node.raw;
  if (node.type !== "VECTOR" || !raw.fillGeometry?.length || !raw.vectorData?.styleOverrideTable?.length) return null;
  const byStyle = new Map(raw.vectorData.styleOverrideTable.filter(s => Array.isArray(s.fillPaints))
    .map(s => [s.styleID, s.fillPaints]));
  if (!raw.fillGeometry.some(region => byStyle.has(region.styleID))) return null;
  // A VOO mask base must be one painted leaf. Its outline, global effects,
  // and native outlines must not be repeated on independently painted paths.
  if (raw.mask || raw.strokeGeometry?.length || raw.strokePaints?.some(p => p.visible !== false && raw.strokeWeight > 0) ||
      raw.effects?.some(effect => effect.visible !== false)) return null;
  const regions = [];
  for (const geom of raw.fillGeometry) {
    const paints = byStyle.get(geom.styleID) ?? raw.fillPaints ?? [];
    if (paints.some(p => !SOLID_AND_LINEAR.has(p.type))) return null;
    const fields = { fillGeometry: [geom] };
    const pen = vectorToPenNode(fields, box, ctx.blobs, { fill: "transparent", stroke: "transparent", strokeWidth: 0 });
    if (!pen) return null;
    fields.fillPaints = paints.map(p => regionPaint(p, node, pen, box));
    regions.push({ fields, pen });
  }
  return regions;
}
