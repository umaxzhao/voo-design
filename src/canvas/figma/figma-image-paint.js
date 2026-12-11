import { figmaMatrix } from "./figma-node-transform.js";

/**
 * Native image filter sliders, as the editor adjustment each one maps to and
 * the scale between them. Figma ranges every slider over -1..1; the editor
 * stores each adjustment in its own range, so the value is multiplied by the
 * scale on import and divided by it on export.
 */
export const IMAGE_FILTER_FIELDS = Object.freeze({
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

/** Native STRETCH stores the manual crop's normalized image sampling matrix. */
export function figmaImagePaint(paint) {
  const mode = paint.imageScaleMode ?? paint.scaleMode ?? "FILL";
  const fields = { imageScaleMode: ({ FILL: "fill", FIT: "fit", TILE: "tile", STRETCH: "crop", CROP: "crop" })[mode] ?? "fill" };
  if (["STRETCH", "CROP"].includes(mode) && paint.transform) {
    const matrix = figmaMatrix(paint.transform);
    const determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2];
    if (Math.abs(determinant) > 1e-10) fields.imageTransform = matrix;
  }
  if (mode === "TILE") fields.imageTileScale = paint.scale > 0 ? paint.scale : 1;
  // Native rotation (degrees, +90 steps) applies to Fill/Fit/Tile; a crop bakes
  // it into the sampling transform instead. The renderer rotates about the box centre.
  if (!["STRETCH", "CROP"].includes(mode) && Number.isFinite(paint.rotation) && paint.rotation !== 0) {
    fields.imageRotation = paint.rotation;
  }
  return fields;
}

/** The inverse of figmaMatrix: an editor sampling matrix (a,b,c,d,e,f) as a native paint transform. */
export function nativeImagePaintTransform(sampling) {
  return { m00: sampling[0], m01: sampling[2], m02: sampling[4], m10: sampling[1], m11: sampling[3], m12: sampling[5] };
}
