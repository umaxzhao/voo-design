import { normalizeCornerRadius } from "../editor/scene_model_core.js";
import { dashPatternFor, effectiveStrokeCap, normalizeStrokeProps } from "../editor/stroke_style.js";
import { normalizeAutoLayout } from "../editor/auto-layout-values.js";

const HORIZONTAL = { MIN: "left", MAX: "right", CENTER: "center", STRETCH: "leftRight", SCALE: "scale" };
const VERTICAL = { MIN: "top", MAX: "bottom", CENTER: "center", STRETCH: "topBottom", SCALE: "scale" };
const ALIGN = { MIN: "start", MAX: "end", CENTER: "center", STRETCH: "stretch" };
// The native legacy SPACE_EVENLY distributes gaps between items. The newer
// SPACE_EVENLY_CSS explicitly includes the two outer gaps.
const DISTRIBUTE = { ...ALIGN, SPACE_BETWEEN: "space-between", SPACE_EVENLY: "space-between", SPACE_EVENLY_CSS: "space-evenly", SPACE_AROUND: "space-around" };
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

const CORNER_FIELDS = {
  tl: "rectangleTopLeftCornerRadius", tr: "rectangleTopRightCornerRadius",
  br: "rectangleBottomRightCornerRadius", bl: "rectangleBottomLeftCornerRadius",
};

export function figmaCornerRadius(raw) {
  if (Object.values(CORNER_FIELDS).some(key => Number.isFinite(raw[key]))) {
    return normalizeCornerRadius(Object.fromEntries(Object.entries(CORNER_FIELDS)
      .map(([corner, field]) => [corner, finite(raw[field], finite(raw.cornerRadius))])));
  }
  return normalizeCornerRadius(raw.cornerRadius);
}

export function nativeCornerFields(node) {
  const radius = normalizeCornerRadius(node.cornerRadius);
  if (typeof radius === "number") return radius ? { cornerRadius: radius } : {};
  return {
    rectangleCornerRadiiIndependent: true,
    ...Object.fromEntries(Object.entries(CORNER_FIELDS).map(([corner, field]) => [field, radius[corner]])),
  };
}

export function nativeStrokeFields(node) {
  const style = normalizeStrokeProps(node);
  const align = node.strokeAlign == null && node.kind !== "path" ? "inside" : style.align;
  const cap = effectiveStrokeCap(style.cap, style.dash);
  return {
    strokeAlign: align.toUpperCase(),
    strokeJoin: node.kind === "rect" && node.strokeJoin == null ? "MITER" : style.join.toUpperCase(),
    strokeCap: cap === "butt" ? "NONE" : cap.toUpperCase(),
    // Take the magnitude of an explicit dash segment before it is normalised: the
    // shared normaliser drops negatives and would then double the pattern.
    dashPattern: dashPatternFor(Array.isArray(node.strokeDash) ? node.strokeDash.map(v => Math.abs(v)) : style.dash, node.strokeWidth),
    miterLimit: style.miterLimit,
  };
}

export function figmaAutoLayout(raw) {
  if (!["HORIZONTAL", "VERTICAL"].includes(raw.stackMode)) return null;
  const basePadding = finite(raw.stackPadding);
  const horizontal = raw.stackMode === "HORIZONTAL";
  const hug = value => typeof value === "string" && value.startsWith("RESIZE_TO_FIT") ? "hug" : "fixed";
  return normalizeAutoLayout({
    direction: horizontal ? "horizontal" : "vertical",
    gap: finite(raw.stackSpacing), crossGap: finite(raw.stackCounterSpacing, finite(raw.stackSpacing)),
    padding: { left: finite(raw.stackHorizontalPadding, basePadding), top: finite(raw.stackVerticalPadding, basePadding),
      right: finite(raw.stackPaddingRight, basePadding), bottom: finite(raw.stackPaddingBottom, basePadding) },
    justifyContent: DISTRIBUTE[raw.stackPrimaryAlignItems] ?? "start",
    alignItems: ALIGN[raw.stackCounterAlignItems] ?? "start",
    widthMode: hug(horizontal ? raw.stackPrimarySizing : raw.stackCounterSizing),
    heightMode: hug(horizontal ? raw.stackCounterSizing : raw.stackPrimarySizing),
    wrap: raw.stackWrap === "WRAP",
  });
}

/** Preserve layout intent without reflowing the imported authored geometry. */
/** Native export settings as the editor's presets; unsupported formats are skipped. */
const EXPORT_MIME = { PNG: "image/png", JPEG: "image/jpeg", SVG: "image/svg+xml" };
const EXPORT_SCALES = [1, 2, 3];
function exportPresetOf(setting) {
  const type = EXPORT_MIME[setting?.imageType];
  if (!type) return null;
  const scale = Math.round(Number(setting.constraint?.value) || 1);
  const quality = Number(setting.quality);
  return { id: crypto.randomUUID(), type, scale: EXPORT_SCALES.includes(scale) ? scale : 1,
    suffix: typeof setting.suffix === "string" ? setting.suffix.slice(0, 32) : "",
    ...(setting.backgroundType === "SOLID" || setting.backgroundType === 0 ? { transparent: false } : {}),
    ...(type === "image/jpeg" && Number.isFinite(quality) ? { quality: String(Math.round(quality * 100) / 100) } : {}) };
}

export function applyFigmaNodeProperties(raw, layer, { outlinedStroke = false, ctx = null } = {}) {
  if (Array.isArray(raw.exportSettings)) {
    const presets = raw.exportSettings.map(exportPresetOf).filter(Boolean);
    if (presets.length) layer.exportPresets = presets;
  }
  if (raw.locked === true) layer.locked = true;
  if (raw.horizontalConstraint || raw.verticalConstraint) {
    layer.constraints = { horizontal: HORIZONTAL[raw.horizontalConstraint] ?? "left", vertical: VERTICAL[raw.verticalConstraint] ?? "top" };
  }
  if (layer.kind === "group") {
    const layout = figmaAutoLayout(raw);
    if (layout) layer.autoLayout = layout;
  }
  if (raw.stackPositioning === "ABSOLUTE") layer.layoutPosition = "absolute";
  if (raw.stackChildPrimaryGrow > 0) layer.layoutGrow = raw.stackChildPrimaryGrow;
  if (raw.stackChildAlignSelf) layer.layoutAlign = ALIGN[raw.stackChildAlignSelf] ?? "start";
  if (layer.kind !== "text" && layer.kind !== "path") layer.cornerRadius = figmaCornerRadius(raw);
  if (raw.cornerSmoothing > 0) layer.cornerSmoothing = raw.cornerSmoothing;
  // An outlined vector has already baked the stroke into its fill geometry.
  // Adding another outline would change both silhouette and opacity.
  if (!outlinedStroke) {
    if (raw.strokeAlign) layer.strokeAlign = raw.strokeAlign.toLowerCase();
    if (raw.strokeJoin) layer.strokeJoin = raw.strokeJoin.toLowerCase();
    const cap = { NONE: "butt", BUTT: "butt", ROUND: "round", SQUARE: "square" }[raw.strokeCap];
    if (cap) layer.strokeCap = cap;
    if (raw.miterLimit > 0) layer.strokeMiterLimit = raw.miterLimit;
    if (raw.dashPattern?.length) layer.strokeDash = raw.dashPattern.filter(value => Number.isFinite(value) && value >= 0);
    // A custom cap size has no editor field.
    if (raw.strokeCapSize && Number(raw.strokeCapSize.value) > 0) {
      ctx?.warnings?.set("stroke-cap-size-dropped", (ctx.warnings.get("stroke-cap-size-dropped") ?? 0) + 1);
    }
  }
  if (layer.kind === "text") {
    if (raw.textDecoration === "UNDERLINE") layer.underline = true;
  }
  return layer;
}
