import { capturePsdTextCoverage } from "../editor/psd-text-coverage.js";
import { matchesPsdPixels } from "./psd-pixel-cache.js";
import { paintTextBody } from "../editor/render_text_node.js";
import { psdTextPixelBounds } from "../editor/psd-type-export.js";
import { createTextNode } from "../editor/scene_model_text_effects.js";
import { measureText, getTextLayout } from "../editor/text_metrics.js";
import { fontStackOf, weightOfStyle } from "../figma/figma-text.js";

// ag-psd moves attributes shared by all runs into the base style. A remaining
// override means a single editor style cannot describe the entire layer.
function hasOverrides(runs) {
  return runs?.some(run => Object.keys(run.style).length > 0);
}

function pointStyle(type) {
  const style = type.style;
  const paragraph = type.paragraphStyle ?? {};
  if (!style || hasOverrides(type.styleRuns) || hasOverrides(type.paragraphStyleRuns) ||
      style.strokeFlag || style.fillFlag === false || style.strikethrough ||
      style.fontCaps || style.fontBaseline || style.kerning || style.baselineShift ||
      (style.horizontalScale ?? 1) !== 1 || (style.verticalScale ?? 1) !== 1 ||
      paragraph.startIndent || paragraph.endIndent || paragraph.firstLineIndent || paragraph.spaceBefore) return null;

  const font = style.font?.name;
  const rgb = style.fillColor;
  if (!font || !rgb || ![rgb.r, rgb.g, rgb.b].every(Number.isFinite) ||
      !(style.fontSize > 0) || !Number.isFinite(style.fontSize)) return null;
  const face = /^(.*?)-(ExtraBold|ExtraLight|SemiBold|DemiBold|Black|Heavy|Bold|Medium|Regular|Roman|Book|Light|Thin)?(Italic|Oblique)?$/i.exec(font);
  const family = face?.[1] || font;
  const weight = style.fauxBold ? "700" : weightOfStyle(face?.[2] ?? "");
  const color = [rgb.r, rgb.g, rgb.b];
  if (Number.isFinite(rgb.a) && rgb.a < 255) color.push(rgb.a);
  const lineHeight = style.autoLeading === false && style.leading > 0
    ? style.leading / style.fontSize : (paragraph.autoLeading ?? 1.2);
  const letterSpacing = (style.tracking ?? 0) * style.fontSize / 1000;
  const align = paragraph.justification ?? "left";
  if (!["left", "center", "right"].includes(align) || lineHeight <= 0 || lineHeight > 3 ||
      letterSpacing < -10 || letterSpacing > 40) return null;
  return {
    fontFamily: fontStackOf(family), fontWeight: weight, italic: Boolean(style.fauxItalic || face?.[3]),
    fontSize: style.fontSize, underline: Boolean(style.underline), align, lineHeight, letterSpacing,
    paragraphSpacing: paragraph.spaceAfter ?? 0,
    fill: "#" + color.map(c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join(""),
  };
}

/** Promote only supported type. When Photoshop supplied pixels, verify the rendered result first. */
export function editablePsdPointText(layer) {
  const type = layer.text;
  if (!type?.text ||
      type.shapeType !== "point" || type.orientation === "vertical" || type.textPath ||
      (type.warp?.style && type.warp.style !== "none") || layer.mask || layer.vectorMask || layer.effects) return null;
  const [a, b, c, d, tx, ty] = type.transform ?? [];
  if (a !== 1 || b !== 0 || c !== 0 || d !== 1 || !Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  const style = pointStyle(type);
  if (!style) return null;

  const node = { ...createTextNode({ x: 0, y: 0, text: type.text, ...style }), ...style };
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) throw new Error("psd-canvas-unavailable");
  if (layer.imageData?.width && !ctx.measureText) return null;
  const { width, height } = measureText(ctx, node);
  const { baseline } = getTextLayout(ctx, node);
  const [px, py] = type.pointBase ?? [0, 0];
  const inset = style.align === "right" ? width : style.align === "center" ? width / 2 : 0;
  Object.assign(node, { x: tx + px - inset, y: ty + py - baseline, width, height });
  if (layer.imageData?.width && !matchesPsdPixels(layer, psdTextPixelBounds(node, ctx), paint => paintTextBody(paint, node))) {
    const coverage = capturePsdTextCoverage(layer, node);
    if (!coverage) return null;
    node.psdTextPixels = coverage;
  }
  node.psdFont = {
    name: type.style.font.name, family: style.fontFamily, weight: style.fontWeight, italic: style.italic,
    fauxBold: Boolean(type.style.fauxBold), fauxItalic: Boolean(type.style.fauxItalic),
  };
  return node;
}
