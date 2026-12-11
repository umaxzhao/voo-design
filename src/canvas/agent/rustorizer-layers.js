/**
 * Converts Rustorizer WASM SVG output into editable VOO canvas layers inside a
 * named Frame, sharing the same single-undo insertion path as Unlimited-SVG.
 */

import { NODE_KIND } from "../editor/scene_model.js";
import { parseSvgWithUiLanguage } from "../editor/editor_svg_import.js";
import { runLocalVectorize } from "../editor/local_vectorize.js";
import { TOOL_ERROR, finiteOrNull, toolError } from "./canvas-asset-shared.js";
import { placeVectorizedNodes } from "./unlimited-svg-layers.js";

export function prepareRustorizerArtwork(svg, bounds, name = "Vectorized image") {
  if (typeof svg !== "string" || !svg.trim()) {
    throw toolError(TOOL_ERROR.VECTOR_EMPTY, "Rustorizer returned an empty SVG.");
  }
  const { nodes, viewBox } = parseSvgWithUiLanguage(svg, { preserveNamedGroups: true, preserveGaussianBlur: true });
  const viewport = viewBox && viewBox.width > 0 && viewBox.height > 0
    ? viewBox
    : { x: 0, y: 0, width: bounds.width, height: bounds.height };
  const drawings = nodes.filter((node) => node.kind !== NODE_KIND.GROUP && !node.maskBase);
  if (!drawings.length) {
    throw toolError(TOOL_ERROR.VECTOR_EMPTY, "Rustorizer produced no visible vector artwork.");
  }
  return { ...placeVectorizedNodes(nodes, viewport, bounds, name), drawings };
}

function buildRustorizerConfig(args = {}) {
  const config = {};
  if (typeof args.preset === "string" && ["clipart", "gradient", "photo", "line"].includes(args.preset)) {
    config.preset = args.preset;
  }
  if (typeof args.algorithm === "string" && ["overlap", "no_overlap"].includes(args.algorithm)) {
    config.algorithm = args.algorithm;
  }
  const colors = finiteOrNull(args.colors);
  if (colors != null) config.max_colors = Math.max(2, Math.min(64, Math.round(colors)));
  if (args.removeBackground === true) config.remove_background = true;
  return config;
}

export async function vectorizeWithRustorizer(
  editor,
  imageBytes,
  args,
  assertSource,
  signal,
  renderedBounds,
  options = {},
) {
  assertSource();
  const result = await runLocalVectorize(imageBytes, buildRustorizerConfig(args), {
    onProgress: options.onProgress,
    signal,
    wasmBytes: options.wasmBytes,
  });
  signal?.throwIfAborted();
  const source = assertSource();
  const placement = renderedBounds ?? source;
  const naturalW = result.width || placement.width || 1;
  const naturalH = result.height || placement.height || 1;
  const ratio = naturalW / naturalH;
  const requestedWidth = finiteOrNull(args.width);
  const requestedHeight = finiteOrNull(args.height);
  const width = Math.max(
    1,
    requestedHeight == null
      ? (requestedWidth ?? (placement.width || naturalW))
      : Math.min(requestedWidth ?? Infinity, requestedHeight * ratio),
  );
  const bounds = {
    x: finiteOrNull(args.x) ?? Math.round((placement.x ?? 0) + (placement.width ?? naturalW) + 40),
    y: finiteOrNull(args.y) ?? placement.y ?? 0,
    width,
    height: width / ratio,
  };
  const art = prepareRustorizerArtwork(result.svg, bounds, args.name ?? "Vectorized image");
  assertSource();
  editor.insertPreparedSvg(art, { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
  editor.selectExactly?.([art.frame.id]);
  return {
    ok: true,
    method: "rustorizer",
    groupId: art.frame.id,
    layerIds: art.drawings.map((node) => node.id),
    ...bounds,
    colors: Array.isArray(result.palette) && result.palette.length
      ? result.palette
      : [...new Set(art.drawings.map((node) => node.fill).filter((fill) => typeof fill === "string" && fill !== "transparent"))],
    paths: art.drawings.filter((node) => node.kind === NODE_KIND.PATH).length,
    category: result.detected_category ?? null,
    warnings: [],
  };
}
