import { activePsdTextCoverage, psdTextCoverageBounds } from "./psd-text-coverage.js";
import { getTextLayout, textFont } from "./text_metrics.js";
import { isDefaultAdjustments } from "./scene_model_core.js";

/** A verified native face is available for point type recovered from a PSD. */
export function canWritePsdPointText(node) {
  const font = node.psdFont, cached = activePsdTextCoverage(node);
  if (cached && (node.width !== cached.boxWidth || node.height !== cached.boxHeight)) return false;
  return node.kind === "text" && font?.name && font.family === node.fontFamily &&
    font.weight === node.fontWeight && font.italic === Boolean(node.italic) &&
    typeof node.text === "string" && node.text.length > 0 && node.fontSize > 0 &&
    /^#[\da-f]{6}([\da-f]{2})?$/i.test(node.fill) &&
    !node.boxWidth && node.direction !== "vertical" && !node.textPath && !node.figmaText &&
    (!node.textCase || node.textCase === "original") && !node.baselineShift &&
    !node.rotation && !node.flipH && !node.flipV && !node.shear && !node.warpMesh && !node.perspectiveQuad &&
    !node.shadow?.enabled && !node.highlight && !(node.stroke && node.strokeWidth > 0) &&
    !node.fills && !node.strokes && !node.fillHidden && (node.fillOpacity ?? 1) === 1 &&
    !node.maskId && !node.clipTo && !node.maskBase && !node.effects && !node.layerBlur && !node.backgroundBlur &&
    (!node.adjustments || isDefaultAdjustments(node.adjustments));
}

export function psdPointTextDescriptor(node) {
  const ctx = document.createElement("canvas").getContext("2d");
  const { baseline } = getTextLayout(ctx, node);
  const inset = node.align === "right" ? node.width : node.align === "center" ? node.width / 2 : 0;
  const [r, g, b, a] = node.fill.slice(1).match(/../g).map(s => parseInt(s, 16));
  const font = node.psdFont;
  return {
    text: node.text, shapeType: "point", pointBase: [0, 0],
    transform: [1, 0, 0, 1, node.x + inset, node.y + baseline],
    left: 0, top: -baseline, right: node.width, bottom: node.height - baseline,
    paragraphStyle: { justification: node.align, spaceAfter: node.paragraphSpacing ?? 0 },
    style: {
      font: { name: font.name }, fauxBold: font.fauxBold, fauxItalic: font.fauxItalic,
      fontSize: node.fontSize, underline: node.underline, autoLeading: false,
      leading: node.fontSize * node.lineHeight, tracking: 1000 * node.letterSpacing / node.fontSize,
      fillColor: a === undefined ? { r, g, b } : { r, g, b, a },
    },
  };
}

/** Integer document-space bounds, including italic overhang and underlines. */
export function psdTextPixelBounds(node, ctx) {
  const cache = activePsdTextCoverage(node);
  if (cache) {
    const box = psdTextCoverageBounds(node, cache);
    const x = Math.floor(box.x), y = Math.floor(box.y);
    return { x, y, width: Math.ceil(box.x + box.width) - x, height: Math.ceil(box.y + box.height) - y };
  }
  const { baseline, lines, lineOffsets, widths } = getTextLayout(ctx, node);
  ctx.save();
  ctx.font = textFont(node);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${node.letterSpacing ?? 0}px`;
  let left = node.x, top = node.y, right = node.x + node.width, bottom = node.y + node.height;
  for (let i = 0; i < lines.length; i++) {
    const metrics = ctx.measureText(lines[i]);
    const spare = node.width - widths[i];
    const x = node.x + (node.align === "right" ? spare : node.align === "center" ? spare / 2 : 0);
    const y = node.y + baseline + lineOffsets[i];
    left = Math.min(left, x - (metrics.actualBoundingBoxLeft ?? 0));
    right = Math.max(right, x + (metrics.actualBoundingBoxRight ?? widths[i]));
    top = Math.min(top, y - (metrics.actualBoundingBoxAscent ?? node.fontSize));
    bottom = Math.max(bottom, y + (metrics.actualBoundingBoxDescent ?? node.fontSize), y + node.fontSize * 0.2);
  }
  ctx.restore();
  const x = Math.floor(left) - 1, y = Math.floor(top) - 1;
  return { x, y, width: Math.ceil(right) + 1 - x, height: Math.ceil(bottom) + 1 - y };
}
