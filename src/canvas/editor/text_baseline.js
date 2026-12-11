/**
 * The one baseline formula shared by the canvas layout, SVG export and both SVG
 * importers. Kept dependency-free so the agent-side importer can use it without
 * pulling in the editor scene model.
 */

export const DEFAULT_ASCENT_RATIO = 0.8;
export const DEFAULT_DESCENT_RATIO = 0.2;
export const DEFAULT_LINE_HEIGHT_RATIO = 1.25;
/**
 * Half-pixel correction between SVG's vertical inline origin and the glyph
 * raster the canvas painter produces. Measured on Chromium/CJK: without it the
 * SVG ink lands one device pixel right and below the canvas ink.
 */
export const VERTICAL_TEXT_RASTER_OFFSET = 0.5;

/**
 * Distance from the top of a line box to the alphabetic baseline.
 * Falls back to the historical 0.8em ascent / 0.2em descent when the host has
 * no real font metrics.
 */
export function baselineOffsetForMetrics({
  fontSize,
  lineHeight,
  ascent,
  descent,
} = {}) {
  const size = Number(fontSize) > 0 ? Number(fontSize) : 16;
  const height =
    Number(lineHeight) > 0 ? Number(lineHeight) : size * DEFAULT_LINE_HEIGHT_RATIO;
  const a = Number.isFinite(ascent) && ascent >= 0 ? Number(ascent) : size * DEFAULT_ASCENT_RATIO;
  const d = Number.isFinite(descent) && descent >= 0 ? Number(descent) : size * DEFAULT_DESCENT_RATIO;
  return (height - a - d) / 2 + a;
}

/** Baseline for a font size with no host metrics (SVG import, headless export). */
export function estimatedBaselineOffset(fontSize, lineHeightRatio = DEFAULT_LINE_HEIGHT_RATIO) {
  const size = Number(fontSize) > 0 ? Number(fontSize) : 16;
  const ratio = Number(lineHeightRatio) > 0 ? Number(lineHeightRatio) : DEFAULT_LINE_HEIGHT_RATIO;
  return baselineOffsetForMetrics({ fontSize: size, lineHeight: size * ratio });
}
