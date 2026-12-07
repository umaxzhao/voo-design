/** Longest side, in pixels, a picture keeps on the editor canvas. */
export const DISPLAY_MAX_SIDE = 2048;
const displayOriginalSizes = new WeakMap();

/** Source dimensions for display copies that actually discarded source pixels. */
export function displayOriginalSize(bitmap) {
  return displayOriginalSizes.get(bitmap);
}

/**
 * A picture larger than DISPLAY_MAX_SIDE is drawn once onto a canvas at that
 * size, so the editor holds and draws far fewer pixels. The stored file keeps
 * full resolution; only the decoded copy in the editor is smaller. Smaller
 * pictures are returned as they are.
 */
export function downscaleForDisplay(image, maxSide = DISPLAY_MAX_SIDE) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const longest = Math.max(width, height);
  if (!(longest > maxSide) || typeof document === "undefined") return image;
  const scale = maxSide / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) return image;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  displayOriginalSizes.set(canvas, { width, height });
  return canvas;
}
