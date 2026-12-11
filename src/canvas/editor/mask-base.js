/**
 * How a mask base is painted while its alpha becomes the mask.
 *
 * Figma mask types:
 * - ALPHA (default): the shape's painted alpha.
 * - LUMINANCE: the shape is painted, then luminance is converted to alpha.
 * - OUTLINE: the shape's outline (its stroke) is the mask, not its fill.
 */
export function maskBasePaint(base) {
  if (!base || base.maskType !== "outline") return base;
  const width = Number(base.strokeWidth) > 0 ? base.strokeWidth : 1;
  const strokes = Array.isArray(base.strokes) && base.strokes.length
    ? base.strokes.map((paint) => ({ ...paint, visible: true }))
    : undefined;
  return {
    ...base,
    // Stroke only: the fill would otherwise mask the whole shape.
    fill: "transparent",
    fills: [],
    fillHidden: true,
    fillOpacity: 0,
    stroke: base.stroke ?? "#000000",
    ...(strokes ? { strokes } : {}),
    strokeHidden: false,
    strokeOpacity: 1,
    strokeWidth: width,
    opacity: 1,
  };
}
