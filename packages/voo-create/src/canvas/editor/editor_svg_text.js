/**
 * Text layers in SVG export: one <text> per node, with a <tspan> per further
 * wrapped or typed line so the export breaks lines where the canvas does.
 */
import { textLines } from "./scene_model.js";
import { getTextLayout, layoutTextLines, textLineHeight } from "./text_metrics.js";
import { VERTICAL_TEXT_RASTER_OFFSET, DEFAULT_ASCENT_RATIO, DEFAULT_DESCENT_RATIO, estimatedBaselineOffset } from "./text_baseline.js";
import { textDirectionOf } from "./text_fidelity.js";
import { escapeXml, number, svgNodeTransform } from "./editor_svg_xml.js";
import { textOnPathToSvg } from "./text_on_path.js";
import { estimateTextSize } from "./text_fidelity.js";

let cachedMeasureCtx = null;

function getMeasurementContext() {
  if (cachedMeasureCtx) return cachedMeasureCtx;
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    try {
      const canvas = document.createElement("canvas");
      cachedMeasureCtx = canvas.getContext("2d");
      if (cachedMeasureCtx) return cachedMeasureCtx;
    } catch {
      // Fall through to OffscreenCanvas or estimate
    }
  }
  if (typeof OffscreenCanvas !== "undefined") {
    try {
      const canvas = new OffscreenCanvas(1, 1);
      cachedMeasureCtx = canvas.getContext("2d");
      if (cachedMeasureCtx) return cachedMeasureCtx;
    } catch {
      // Fall through to estimate
    }
  }
  return null;
}

/**
 * Distance from a vertical text node's box top to the SVG inline start.
 * Shared by the exporter and both importers so save/reopen is an exact inverse.
 * Uses the same 0.8em/0.2em estimate on every side: real font metrics differ
 * between the export canvas and the importer's measuring canvas.
 */
export function verticalTextTopOffset(fontSize, lineHeightRatio = 1.25) {
  const size = Number(fontSize) > 0 ? Number(fontSize) : 16;
  const ratio = Number(lineHeightRatio) > 0 ? Number(lineHeightRatio) : 1.25;
  const ascent = size * DEFAULT_ASCENT_RATIO;
  const descent = size * DEFAULT_DESCENT_RATIO;
  return (size * ratio - ascent - descent) / 2 - VERTICAL_TEXT_RASTER_OFFSET;
}

/**
 * Measures text width for SVG text importing.
 * In browser/Electron environments with Canvas2D, uses ctx.measureText.
 * In headless Node environments without DOM, falls back to estimateTextSize.
 */
export function measureSvgTextWidth(
  text,
  fontSize = 16,
  fontFamily = "sans-serif",
  fontWeight = "normal",
  letterSpacing = 0,
) {
  const fSize = Number(fontSize) > 0 ? Number(fontSize) : 16;
  const fFam = fontFamily ? String(fontFamily).replace(/['"]/g, "").trim() : "sans-serif";
  const fWeight = fontWeight ? String(fontWeight).trim() : "normal";
  const lSpacing = Number(letterSpacing) || 0;

  const ctx = getMeasurementContext();
  if (ctx && typeof ctx.measureText === "function") {
    try {
      ctx.save();
      ctx.font = `${fWeight} ${fSize}px ${fFam}`;
      if ("letterSpacing" in ctx && lSpacing) {
        ctx.letterSpacing = `${lSpacing}px`;
      }
      const rawLines = String(text ?? "").split("\n");
      let maxWidth = 0;
      for (const line of rawLines) {
        let w = ctx.measureText(line || " ").width;
        if (lSpacing && (!("letterSpacing" in ctx) || ctx.letterSpacing !== `${lSpacing}px`)) {
          w += lSpacing * line.length;
        }
        if (w > maxWidth) maxWidth = w;
      }
      ctx.restore();
      if (Number.isFinite(maxWidth) && maxWidth > 0) {
        return maxWidth;
      }
    } catch {
      // Fall back to heuristic below
    }
  }

  const estimated = estimateTextSize(text, fSize, 0, { letterSpacing: lSpacing });
  return estimated.width;
}

/**
 * Calculates the horizontal offset to add to the anchor coordinate
 * based on SVG text-anchor ('middle', 'end', or 'start'/default).
 */
export function calculateSvgTextAnchorOffset(textAnchor, textWidth) {
  const anchor = String(textAnchor ?? "").toLowerCase().trim();
  if (anchor === "middle") {
    return -textWidth / 2;
  }
  if (anchor === "end") {
    return -textWidth;
  }
  return 0;
}

import { activePsdTextCoverage, psdTextCoverageBounds, psdTextCoverageCanvas } from "./psd-text-coverage.js";
import { importedTextCache } from "./imported-text-cache.js";

/**
 * A minimal measurement context backed by the same heuristic the canvas uses
 * when Canvas2D metrics are unavailable.
 */
function estimateMeasureContext(node) {
  return {
    font: "",
    save() {},
    restore() {},
    measureText: (text) => ({
      width: estimateTextSize(text, node.fontSize, 0).width,
    }),
  };
}

/** The lines a text node exports: always wrap a fixed box, like the canvas. */
function svgTextLines(node, measureCtx) {
  if (!(node.boxWidth > 0)) return textLines(node);
  return layoutTextLines(measureCtx ?? estimateMeasureContext(node), node);
}

function textTransformAttr(node) {
  const attr = svgNodeTransform(node);
  return attr ? ` ${attr}` : "";
}

/**
 * One <text> (or one line bearing one <tspan> per wrapped line) — a bare
 * <text> flattens every newline and wrap into a single horizontal run, the
 * canvas this exports never draws it that way.
 */
export function textElement(node, measureCtx, idOf = () => null) {
  // A CSS url(data:image/svg+xml,...) is not an SVG paint server. Resolve
  // fill and stroke through the same local definitions used by vector shapes.
  const coverage = activePsdTextCoverage(node);
  const bitmap = coverage && psdTextCoverageCanvas(coverage, node.fill);
  if (bitmap) {
    const { x, y, width, height } = psdTextCoverageBounds(node, coverage);
    return `<image${textTransformAttr(node)} preserveAspectRatio="none" x="${number(x)}" y="${number(y)}" width="${number(width)}" height="${number(height)}" opacity="${number(node.fillOpacity ?? 1)}" href="${bitmap.toDataURL("image/png")}"><title>${escapeXml(node.text)}</title></image>`;
  }
  const cache = importedTextCache(node);
  const paintBox = cache ? { ...node, x: 0, y: 0, width: cache.width, height: cache.height } : node;
  const fill = idOf(node.fill, paintBox) ?? node.fill ?? "#000000";
  const stroke = idOf(node.stroke, node) ?? node.stroke;
  if (node.textPath && !cache) {
    const svg = textOnPathToSvg({ ...node, fill, stroke }, measureCtx);
    if (svg) {
      const transform = textTransformAttr(node);
      return transform ? `<g${transform}>${svg}</g>` : svg;
    }
  }
  const physicalAlign = node.align === "center" ? "center" : node.align === "right" ? "right" : "left";
  const vertical = node.direction === "vertical";
  const bidiDirection = vertical ? "ltr" : textDirectionOf(node.text);
  // In RTL, SVG's start/end flip; choose the logical anchor that keeps the
  // same physical edge as the canvas textAlign value.
  const anchor = vertical
    ? (physicalAlign === "center" ? "middle" : physicalAlign === "right" ? "end" : "start")
    : physicalAlign === "center"
      ? "middle"
      : (physicalAlign === "right") === (bidiDirection === "rtl")
        ? "start"
        : "end";
  const lines = svgTextLines(node, measureCtx);
  // 直排 columns advance leftwards: the first line is the rightmost column,
  // exactly like the canvas painter's colX calculation.
  const x = vertical
    ? node.x + Math.max(0, lines.length - 1) * textLineHeight(node) - VERTICAL_TEXT_RASTER_OFFSET
    : physicalAlign === "center"
      ? node.x + node.width / 2
      : physicalAlign === "right"
        ? node.x + node.width
        : node.x;
  const spacing = node.letterSpacing ?? 0;
  const strokeParts =
    node.stroke && (node.strokeWidth ?? 0) > 0
      ? ` stroke="${escapeXml(stroke)}" stroke-width="${number(node.strokeWidth)}" stroke-linejoin="round" paint-order="stroke fill"`
      : "";
  const shadow = node.shadow?.enabled ? node.shadow : null;
  const filterPart = shadow
    ? ` style="filter:drop-shadow(${number(shadow.offsetX ?? 0)}px ${number(shadow.offsetY ?? 0)}px ${number(shadow.blur ?? 0)}px ${escapeXml(shadow.color ?? "#000000")})"`
    : "";
  if (cache) {
    const placement = `translate(${number(node.x)} ${number(node.y)}) scale(${node.width / cache.width} ${node.height / cache.height})`;
    const opacity = node.opacity != null && node.opacity < 1 ? ` opacity="${number(node.opacity)}"` : "";
    const fillOpacity = node.fillOpacity != null ? ` fill-opacity="${number(node.fillOpacity)}"` : "";
    const strokeOpacity = node.strokeOpacity != null ? ` stroke-opacity="${number(node.strokeOpacity)}"` : "";
    return `<g${textTransformAttr(node)}><path d="${escapeXml(cache.path)}" transform="${placement}" fill="${escapeXml(fill)}"${opacity}${fillOpacity}${strokeOpacity}${strokeParts}${filterPart}><title>${escapeXml(node.text)}</title></path></g>`;
  }
  const styleParts = [
    spacing ? ` letter-spacing="${number(spacing)}"` : "",
    node.italic ? ' font-style="italic"' : "",
    node.underline ? ' text-decoration="underline"' : "",
    // 直排: columns right-to-left, every glyph upright like the canvas painter.
    node.direction === "vertical" ? ' writing-mode="vertical-rl"' : "",
    bidiDirection === "rtl" ? ' direction="rtl"' : "",
    node.direction === "vertical" ? ` text-orientation="${node.textOrientation === "mixed" ? "mixed" : "upright"}"` : "",
    node.fillOpacity != null && node.fillOpacity < 1 ? ` fill-opacity="${number(node.fillOpacity)}"` : "",
    node.strokeOpacity != null && node.strokeOpacity < 1 ? ` stroke-opacity="${number(node.strokeOpacity)}"` : "",
    strokeParts,
    filterPart,
  ].join("");

  const transformAttr = textTransformAttr(node);
  const textTransform = node.highlight ? "" : transformAttr;
  // Same baseline as the canvas painter: real metrics when a context is
  // available, the shared 0.8em/0.2em estimate otherwise.
  const layout = measureCtx ? getTextLayout(measureCtx, node) : null;
  const baseline = layout?.baseline ?? estimatedBaselineOffset(node.fontSize, textLineHeight(node) / node.fontSize);
  // Horizontal SVG y is a baseline. In vertical writing it is the inline
  // start (top of the em box); the importer applies the same offset.
  const textY = vertical
    ? node.y + verticalTextTopOffset(node.fontSize, textLineHeight(node) / node.fontSize)
    : node.y + baseline;

  const head =
    `<text x="${number(x)}" y="${number(textY)}" font-family="${escapeXml(
      node.fontFamily ?? "sans-serif",
    )}" font-size="${number(node.fontSize)}" font-weight="${node.fontWeight ?? "normal"}" fill="${escapeXml(
      fill,
    )}"${node.opacity != null && node.opacity < 1 ? ` opacity="${number(node.opacity)}"` : ""} text-anchor="${anchor}"${styleParts}${textTransform}>`;
  const textBody =
    lines.length === 1
      ? `${head}${escapeXml(lines[0])}</text>`
      : `${head}${escapeXml(lines[0])}${wrappedTail(node, lines, x, textY)}</text>`;

  if (node.highlight) {
    const highlightRect = `<rect x="${number(node.x)}" y="${number(node.y)}" width="${number(node.width)}" height="${number(node.height)}" fill="${escapeXml(node.highlight)}"/>`;
    if (transformAttr) {
      return `<g${transformAttr}>${highlightRect}${textBody}</g>`;
    }
    return `${highlightRect}${textBody}`;
  }
  return textBody;
}

/** One <tspan> per further wrapped/typed line, stepped by the line pitch. */
function wrappedTail(node, lines, anchorX, anchorY) {
  // Horizontal: every continuation restarts at the head's x and steps down.
  // 直排 columns advance to the LEFT (dx), each restarting at the head's y.
  if (node.direction === "vertical") {
    return lines
      .slice(1)
      .map(
        (line) =>
          `<tspan dx="${number(-textLineHeight(node))}" y="${number(anchorY)}">${escapeXml(line)}</tspan>`,
      )
      .join("");
  }
  return lines
    .slice(1)
    .map(
      (line) =>
        `<tspan x="${number(anchorX)}" dy="${number(textLineHeight(node))}">${escapeXml(line)}</tspan>`,
    )
    .join("");
}
