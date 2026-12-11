import { factorIsSet } from "./skia_adjustment_support.js";
import { isDeformed } from "./scene_state_contract.js";
import { isHiddenByGroup, NODE_KIND } from "./scene_model.js";
import { isImageFill, parseTextureFill } from "../color_picker/texture-fill.js";

/** Backdrop reads must see preceding layers, rather than an empty node buffer. */
export function requiresSvgSceneRaster(doc) {
  return (doc.nodes ?? []).some(node => node.visible !== false &&
    !isHiddenByGroup(doc, node) && (node.backgroundBlur > 0 ||
      node.effects?.glass?.enabled || node.kind === NODE_KIND.ADJUSTMENT));
}

/** SVG has no native equivalent for the editor's pixel kernels and layer styles. */
export function needsSvgRaster(node) {
  const adjustments = node.adjustments ?? {};
  const activeAdjustment = Object.keys(adjustments)
    .filter(key => key !== "liveFilters")
    .some(key => factorIsSet(adjustments, key));
  // Image sizing and layered image paints use the authoritative compositor.
  // Texture tiles have native SVG patterns and retain vector silhouettes.
  const imagePaint = fill => isImageFill(fill) && !parseTextureFill(fill);
  const sizedImagePaint = Array.isArray(node.fills) && node.fills.some(paint => imagePaint(paint.fill)) || node.imageScaleMode && imagePaint(node.fill);
  // Effects stay on the compositor unless they are simple paint layers.
  // Inner shadow, bevel, satin, glass and texture need filter chains or
  // backdrop reads the exporter does not reproduce exactly; background blur
  // reads the backdrop, which a standalone SVG cannot do. Bevel is a
  // directional alpha difference plus box blur (bevel-alpha.js), not a
  // standard lighting primitive: an SVG approximation would change the blur
  // kernel and clamp order. Satin is an absolute alpha difference followed
  // by a box blur; SVG has no absolute-value primitive and its Gaussian blur
  // would change the result. Glass samples the backdrop, and texture is a
  // procedural noise field blended with overlay: SVG feTurbulence produces a
  // different field, so neither can match the compositor pixel for pixel.
  return sizedImagePaint || node.kind === NODE_KIND.IMAGE && (Array.isArray(node.fills) || node.imageScaleMode || node.fill && node.fill !== "transparent") ||
    Object.entries(node.effects ?? {}).some(([key, effect]) => effect?.enabled && key !== "glow") ||
    activeAdjustment ||
    adjustments.liveFilters?.some(filter => filter.enabled !== false) ||
    isDeformed(node) || node.layerBlur > 0 || node.noise?.opacity > 0;
}
