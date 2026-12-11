import { figmaObject as asObject, figmaArray as asArray, figmaNumber as asNumber, figmaHashHex as hashHex } from "./figma-value.js";
import { imageBytesToDataUrl } from "./fig-file.js";
import { formatGradient } from "../color_picker/gradient_fill.js";
import { blendModeOf } from "./figma-effects.js";
import { figmaImagePaint } from "./figma-image-paint.js";
/** Every channel byte as hex, so a paint costs a lookup instead of a format. */
const HEX_BYTE = Array.from({ length: 256 }, (_, value) => value.toString(16).padStart(2, "0"));
import { normalizeAdjustments } from "../editor/scene_model_adjustments.js";
function channelHex(unit) {
  const clamped = Math.min(1, Math.max(0, unit));
  return HEX_BYTE[Math.round(clamped * 255)];
}

/** A CANVAS record's page background as opaque hex, or null when it has none. */
export function canvasBackgroundHex(raw) {
  const color = asObject(raw?.backgroundColor);
  if (!color) return null;
  return `#${channelHex(asNumber(color.r))}${channelHex(asNumber(color.g))}${channelHex(asNumber(color.b))}`;
}
/** First visible solid paint as `#rrggbb` (or `#rrggbbaa` when translucent). */
export function solidPaintHex(paints) {
  for (const entry of asArray(paints)) {
    const paint = asObject(entry);
    if (!paint || paint.visible === false || paint.type !== "SOLID") continue;
    const color = asObject(paint.color);
    if (!color) continue;
    const alpha = asNumber(color.a, 1) * asNumber(paint.opacity, 1);
    const rgb = `#${channelHex(asNumber(color.r))}${channelHex(asNumber(color.g))}${channelHex(asNumber(color.b))}`;
    return alpha >= 0.999 ? rgb : `${rgb}${channelHex(alpha)}`;
  }
  return null;
}

/** Figma gradient paint types the editor can draw, mapped to the editor gradient kind. */
const GRADIENT_KINDS = Object.freeze({
  GRADIENT_LINEAR: "linear",
  GRADIENT_RADIAL: "radial",
  GRADIENT_ANGULAR: "angular",
  GRADIENT_DIAMOND: "diamond",
});

/** Converts one gradient stop; stops without a colour are dropped. */
function gradientStopOf(stop) {
  const color = asObject(stop?.color);
  if (!color) return null;
  const rgb = `#${channelHex(asNumber(color.r))}${channelHex(asNumber(color.g))}${channelHex(asNumber(color.b))}`;
  return {
    color: rgb,
    opacity: asNumber(color.a, 1) * 100,
    position: asNumber(stop.position) * 100,
  };
}

/**
 * The editor CSS gradient for the first visible gradient paint, or null.
 *
 * Figma places a gradient with a transform from its unit space to the node box;
 * the gradient axis runs from (0, 0.5) to (1, 0.5) in that space. Linear
 * gradients keep that axis as their start and end points (percent of the box),
 * so the editor draws the same direction the designer set.
 */
export function gradientPaintFill(paints) {
  for (const entry of asArray(paints)) {
    const paint = asObject(entry);
    if (!paint || paint.visible === false) continue;
    const kind = GRADIENT_KINDS[paint.type];
    if (!kind) continue;
    // Decoded paints carry the stops as `stops`; older exports name them `gradientStops`.
    const stops = asArray(paint.stops ?? paint.gradientStops).map(gradientStopOf).filter(Boolean);
    if (stops.length < 2) continue;
    const matrix = asObject(paint.transform) ?? {};
    const m = (key, fallback) => asNumber(matrix[key], fallback);
    if (kind === "linear") {
      const geometry = {
        centerX: 50,
        centerY: 50,
        startX: (m("m02", 0) + m("m01", 0) * 0.5) * 100,
        startY: (m("m12", 0) + m("m11", 1) * 0.5) * 100,
        endX: (m("m00", 1) + m("m01", 0) * 0.5 + m("m02", 0)) * 100,
        endY: (m("m10", 0) + m("m11", 1) * 0.5 + m("m12", 0)) * 100,
      };
      return formatGradient("linear", "90deg", stops, geometry);
    }
    // The native transform maps gradient space to the node box. A radial or
    // diamond gradient's unit radius is 0.5, so a scaled basis shrinks the
    // painted ellipse; ignoring it renders a half-size highlight as full-size.
    // A conic gradient's basis is rotated by its start angle, so recover both
    // the basis scale and the rotation from the matrix.
    const width = Math.hypot(m("m00", 1), m("m10", 0));
    const height = Math.hypot(m("m01", 0), m("m11", 1));
    const angle = kind === "angular" ? Math.atan2(-m("m10", 0), m("m00", 1)) : 0;
    const angleDeg = (90 - angle * 180 / Math.PI + 360) % 360;
    const geometry = {
      centerX: (m("m02", 0) + (m("m00", 1) + m("m01", 0)) / 2) * 100,
      centerY: (m("m12", 0) + (m("m10", 0) + m("m11", 1)) / 2) * 100,
      width: width > 0 ? width * 100 : 100,
      height: height > 0 ? height * 100 : 100,
    };
    return formatGradient(kind, `${angleDeg}deg`, stops, geometry);
  }
  return null;
}

/** The first visible image paint, if any. */
export function imagePaint(paints) {
  for (const entry of asArray(paints)) {
    const paint = asObject(entry);
    if (paint && paint.visible !== false && paint.type === "IMAGE") return paint;
  }
  return null;
}

/** Native image filter slider (-1..1) -> editor adjustment range and value scale. */
const IMAGE_FILTER_FIELDS = Object.freeze({
  exposure: 2,
  contrast: 100,
  saturation: 100,
  temperature: 100,
  tint: 100,
  highlights: 100,
  shadows: 100,
  brightness: 100,
  vibrance: 100,
});

/**
 * Editor adjustments for the native image filter sliders on a fill paint.
 * Figma ranges every slider over -1..1; the editor stores each adjustment in
 * its own range, so the value is scaled into that range and clamped there.
 * `detail` and `vignette` have no faithful editor counterpart and are skipped.
 */
export function imageFilterAdjustments(raw) {
  const paint = asArray(raw?.fillPaints).map(asObject)
    .find(entry => entry && (asObject(entry.paintFilter) || asObject(entry.filterColorAdjust)));
  if (!paint) return null;
  // The newer message wins over the legacy struct when both are present.
  const filter = { ...(asObject(paint.filterColorAdjust) ?? {}), ...(asObject(paint.paintFilter) ?? {}) };
  const values = {};
  for (const [field, scale] of Object.entries(IMAGE_FILTER_FIELDS)) {
    const value = filter[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value === 0) continue;
    values[field] = { enabled: true, value: value * scale };
  }
  return Object.keys(values).length ? normalizeAdjustments(values) : null;
}
/** Keep paints on their owning node, in Figma's bottom-to-top order. */
export function fillPaintsOf(raw, ctx) {
  return asArray(raw.fillPaints).map((paint) => {
    if (!asObject(paint)) return null;
    let fill = solidPaintHex([{ ...paint, visible: true, opacity: 1 }])
      ?? gradientPaintFill([{ ...paint, visible: true }]);
    let imageId;
    if (paint.type === "IMAGE") {
      const hash = hashHex(asObject(paint.image)?.hash);
      const bytes = hash && ctx.images.get(hash);
      if (!hash || !ctx.imageHashes.has(hash)) return null;
      imageId = `img-${hash}`;
      if (ctx.externalAssets) fill = "transparent";
      else {
        if (!bytes) return null;
        // One image can fill many layers; encode its data URL once per asset.
        ctx.assets[imageId] ??= imageBytesToDataUrl(bytes);
        fill = ctx.assets[imageId];
      }
    }
    if (!fill) return null;
    return { fill, ...(imageId ? { imageId, ...figmaImagePaint(paint) } : {}), opacity: asNumber(paint.opacity, 1),
      visible: paint.visible !== false, blendMode: blendModeOf(paint) };
  }).filter(Boolean);
}
