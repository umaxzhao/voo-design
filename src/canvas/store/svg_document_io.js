/**
 * SVG as a document format: opening a `.svg` builds an editable design, and
 * saving writes the focused page back as SVG. The SVG writer cannot represent
 * everything the editor can, so `svgSaveLosses` lists what would be dropped
 * before the file is written.
 */
import { isSvgString, parseSvgWithUiLanguage } from "../editor/editor_svg.js";
import { NODE_KIND, createDocument } from "../editor/scene_doc_factory.js";
import { VOO_FILE_FORMAT } from "../../../electron/voo_format.js";
import { needsSvgRaster, requiresSvgSceneRaster } from "../editor/svg-raster-support.js";
import { booleanOutlineRoundtrips } from "../editor/svg-boolean.js";

/** Node kinds the SVG writer represents. Other visible kinds are reported as losses. */
const SVG_WRITABLE_KINDS = new Set([
  NODE_KIND.RECT,
  NODE_KIND.ELLIPSE,
  NODE_KIND.PATH,
  NODE_KIND.BOOLEAN,
  NODE_KIND.TEXT,
  NODE_KIND.IMAGE,
]);

export function isSvgFileName(fileName) {
  return /\.svg$/i.test(fileName ?? "");
}

/**
 * Parses SVG bytes into a v1 `.voo` envelope with one design document.
 * Throws when the bytes are not a usable SVG: a silent empty canvas would hide the error.
 */

/** Announces non-fatal SVG import skips so the editor can show them. */
export function announceImportWarnings(warnings, fileName = "", dispatch = null) {
  if (!warnings?.length) return;
  const send = dispatch ?? (typeof window !== "undefined"
    ? (event) => window.dispatchEvent(event)
    : null);
  send?.(new CustomEvent("voo:import-warnings", { detail: { warnings, fileName } }));
}

export function svgBytesToVooFile(bytes) {
  const text = new TextDecoder().decode(bytes);
  if (!isSvgString(text)) throw new Error("invalid-svg-file");
  // The editor language decides <switch systemLanguage>; navigator is only a fallback.
  const { nodes, width, height, warnings } = parseSvgWithUiLanguage(text);
  if (!(width > 0) || !(height > 0)) throw new Error("invalid-svg-file");

  const doc = createDocument(width, height, "transparent");
  doc.nodes = nodes;
  return {
    format: VOO_FILE_FORMAT,
    version: 1,
    document: doc,
    images: {},
    // Non-fatal skips (for example an external <use>), shown by the editor.
    warnings: warnings ?? [],
  };
}

/**
 * Lists what an SVG save would drop, as translation keys with params.
 * Empty when the whole document round-trips.
 */
export function svgSaveLosses({ pageCount, sceneDoc }) {
  const losses = [];
  if (pageCount > 1) losses.push({ key: "save.loss.pages" });
  const kinds = new Set(
    (sceneDoc?.nodes ?? [])
      .filter((node) => node.visible !== false && !SVG_WRITABLE_KINDS.has(node.kind))
      .map((node) => node.kind),
  );
  if (kinds.size > 0) losses.push({ key: "svg.save.lossKinds", params: { kinds: [...kinds].join(", ") } });
  const visible = (sceneDoc?.nodes ?? []).filter((node) => node.visible !== false);
  // Boolean outlines that can be tagged and rebuilt on import are not losses.
  const booleanCount = visible.filter(
    (node) => node.kind === NODE_KIND.BOOLEAN && !booleanOutlineRoundtrips(node),
  ).length;
  if (booleanCount > 0) losses.push({ key: "svg.save.lossBoolean", params: { count: booleanCount } });
  if (requiresSvgSceneRaster(sceneDoc ?? {}) || sceneDoc?.nodes?.some(node => node.visible !== false && needsSvgRaster(node))) losses.push({ key: "svg.save.rasterized" });
  return losses;
}
