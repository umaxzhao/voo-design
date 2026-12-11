/**
 * Text style from a Figma TEXT record.
 *
 * The family and style are kept as the design names them, so a font that is
 * not installed here still reads as the designer's choice: the node renders
 * with a fallback face, and the family is listed as missing. Installing the
 * font later makes the same node render correctly, with no re-import.
 */

import { TEXT_LETTER_SPACING_BOUNDS, LINE_HEIGHT_RATIO } from "../editor/scene_model_core.js";
import { BUNDLED_FONTS } from "../editor/font_loader.js";

import { isGoogleFamily } from "../editor/google_fonts_index.js";

/** Families the editor bundles or can load on demand. */
export function isFigmaFontAvailable(family) {
  return BUNDLED_FONTS.some((font) => font.family === family) || isGoogleFamily(family);
}

const WEIGHT_KEYWORDS = [
  [/extra\s*-?\s*bold|ultra\s*-?\s*bold/i, "800"],
  [/extra\s*-?\s*light|ultra\s*-?\s*light/i, "200"],
  [/semi\s*-?\s*bold|demi\s*-?\s*bold/i, "600"],
  [/black|heavy/i, "900"],
  [/thin|hairline/i, "100"],
  [/light/i, "300"],
  [/medium/i, "500"],
  [/bold/i, "700"],
  [/regular|normal|book|roman/i, "normal"],
];

const ALIGNMENTS = { LEFT: "left", CENTER: "center", RIGHT: "right", JUSTIFIED: "left" };
/** Figma TextCase names the editor supports; small caps fall back to the original text. */
const TEXT_CASES = { ORIGINAL: "original", UPPER: "upper", LOWER: "lower", TITLE: "title" };

/** Weight the editor stores for a Figma style name ("Bold", "Semibold Italic", ...). */
export function weightOfStyle(style) {
  const match = WEIGHT_KEYWORDS.find(([pattern]) => pattern.test(style));
  return match ? match[1] : "normal";
}

/**
 * The font stack a node carries. Bundled families keep their own stack, so they
 * load; any other family is named in quotes and falls back to the system face
 * until it is installed.
 */
export function fontStackOf(family) {
  const bundled = BUNDLED_FONTS.find((font) => font.family === family);
  if (bundled) return bundled.stack;
  return `'${family.replace(/'/g, "")}', sans-serif`;
}

function lineHeightRatio(lineHeight, fontSize) {
  if (!lineHeight || lineHeight.units === "AUTO") return LINE_HEIGHT_RATIO;
  const value = Number(lineHeight.value);
  if (!Number.isFinite(value) || value <= 0) return LINE_HEIGHT_RATIO;
  if (lineHeight.units === "PERCENT") return value / 100;
  if (lineHeight.units === "RAW") return value;
  return fontSize > 0 ? value / fontSize : LINE_HEIGHT_RATIO;
}

function letterSpacingPx(letterSpacing, fontSize) {
  const value = Number(letterSpacing?.value);
  if (!Number.isFinite(value)) return 0;
  const px = letterSpacing.units === "PERCENT" ? (value / 100) * fontSize : value;
  return Math.min(TEXT_LETTER_SPACING_BOUNDS.max, Math.max(TEXT_LETTER_SPACING_BOUNDS.min, px));
}

/**
 * Editor text fields for one Figma TEXT record: family, weight, italic, size,
 * alignment, line height, letter spacing and the wrapping box width.
 *
 * `figmaFont` keeps the original family and style name, so the properties panel
 * and the missing-font report can refer to what the designer chose.
 */
export function textStyleOf(raw, fontSize) {
  const fontName = raw.fontName && typeof raw.fontName === "object" ? raw.fontName : {};
  const family = typeof fontName.family === "string" && fontName.family ? fontName.family : "Inter";
  const style = typeof fontName.style === "string" ? fontName.style : "Regular";
  const autoResize = raw.textAutoResize;
  return {
    fontFamily: fontStackOf(family),
    fontWeight: weightOfStyle(style),
    italic: /italic|oblique/i.test(style),
    align: ALIGNMENTS[raw.textAlignHorizontal] ?? "left",
    textCase: TEXT_CASES[raw.textCase] ?? "original",
    lineHeight: lineHeightRatio(raw.lineHeight, fontSize),
    letterSpacing: letterSpacingPx(raw.letterSpacing, fontSize),
    ...(Number.isFinite(raw.paragraphSpacing) && raw.paragraphSpacing > 0
      // The editor's paragraph spacing range is 0-200.
      ? { paragraphSpacing: Math.min(200, raw.paragraphSpacing) } : {}),
    // Fixed-width text wraps at its frame; auto-width text sizes to its lines.
    boxWidth: autoResize === "WIDTH_AND_HEIGHT" || autoResize === undefined ? 0 : Math.max(1, Number(raw.size?.x) || 0),
    figmaFont: { family, style, ...(fontName.postscript ? { postscript: fontName.postscript } : {}),
      ...(raw.fontVersion ? { version: raw.fontVersion } : {}) },
  };
}

const FACE_WEIGHTS = {
  100: "Thin", 200: "Extra Light", 300: "Light", 400: "Regular", 500: "Medium",
  600: "Semi Bold", 700: "Bold", 800: "Extra Bold", 900: "Black",
};
const numericWeight = weight => ({ normal: "400", bold: "700" })[weight] ?? String(weight);

/** Reuse an imported face's exact naming until the user changes that face. */
export function exportFontFace(node) {
  const original = node.figmaFont;
  const family = String(node.fontFamily ?? original?.family ?? "Inter")
    .split(",")[0].trim().replace(/^['"]|['"]$/g, "") || "Inter";
  const weight = numericWeight(node.fontWeight ?? weightOfStyle(original?.style ?? ""));
  const italic = Boolean(node.italic ?? /italic|oblique/i.test(original?.style ?? ""));
  if (family === original?.family && original.style &&
      weight === numericWeight(weightOfStyle(original.style)) &&
      italic === /italic|oblique/i.test(original.style)) return original;
  const style = FACE_WEIGHTS[weight] ?? "Regular";
  return { family, style: italic ? (style === "Regular" ? "Italic" : `${style} Italic`) : style };
}
