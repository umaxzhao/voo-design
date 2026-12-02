/** Compare the full source and candidate, including ink outside either box. */
export function matchesPsdPixels(layer, bounds, paintLayer) {
  const original = layer.imageData;
  if (!original?.width || !original.height) return true;
  if (typeof document === "undefined" || !(original.data instanceof Uint8ClampedArray || original.data instanceof Uint8Array)) return false;
  const left = Math.floor(Math.min(layer.left, bounds.x)), top = Math.floor(Math.min(layer.top, bounds.y));
  const width = Math.ceil(Math.max(layer.left + original.width, bounds.x + bounds.width)) - left;
  const height = Math.ceil(Math.max(layer.top + original.height, bounds.y + bounds.height)) - top;
  // Leave larger layers on the existing cached path; the parity probe is temporary.
  if (!(width > 0 && height > 0) || width > 8192 || height > 8192 || width * height > 4_194_304) return false;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const paint = canvas.getContext("2d");
    if (!paint?.getImageData) return false;
    paint.translate(-left, -top);
    paintLayer(paint);
    const rendered = paint.getImageData(0, 0, width, height).data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const sx = x + left - layer.left, sy = y + top - layer.top;
        const src = (sy * original.width + sx) * 4, dst = (y * width + x) * 4;
        const alpha = sx >= 0 && sx < original.width && sy >= 0 && sy < original.height ? original.data[src + 3] : 0;
        if (rendered[dst + 3] !== alpha || alpha && (rendered[dst] !== original.data[src] ||
            rendered[dst + 1] !== original.data[src + 1] || rendered[dst + 2] !== original.data[src + 2])) return false;
      }
    }
    return true;
  } finally { canvas.width = canvas.height = 0; }
}
