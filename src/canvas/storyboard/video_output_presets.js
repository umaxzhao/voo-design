/** Output presets and geometry for storyboard renders. */
export const VIDEO_ASPECTS = Object.freeze(["16:9", "9:16", "1:1"]);
export const VIDEO_QUALITIES = Object.freeze(["720p", "1080p", "1440p"]);
export const DEFAULT_VIDEO_OUTPUT = Object.freeze({ aspect: "16:9", quality: "1080p" });

const SHORT_EDGE = Object.freeze({ "720p": 720, "1080p": 1080, "1440p": 1440 });
const even = (value) => value + (value % 2);

/** Dimensions for an aspect ratio at a clarity preset (short edge is fixed). */
export function videoOutputDimensions(aspect = "16:9", quality = "1080p") {
  const [w, h] = String(aspect)
    .split(":")
    .map((value) => Number(value) || 1);
  const short = SHORT_EDGE[quality] ?? SHORT_EDGE["1080p"];
  const long = Math.round((short * Math.max(w, h)) / Math.min(w, h));
  return w >= h
    ? { width: even(long), height: even(short) }
    : { width: even(short), height: even(long) };
}

/** Numeric ratio for CSS previews, e.g. "9 / 16". */
export function aspectCss(aspect = "16:9") {
  const [w, h] = String(aspect).split(":");
  return `${Number(w) || 1} / ${Number(h) || 1}`;
}

/**
 * Fit a source into an output box without ever changing its proportions.
 * contain letterboxes, cover crops.
 */
export function fitVideoRect(sourceWidth, sourceHeight, targetWidth, targetHeight, mode = "cover") {
  const sw = Math.max(1, Number(sourceWidth) || 1);
  const sh = Math.max(1, Number(sourceHeight) || 1);
  const tw = Math.max(1, Number(targetWidth) || 1);
  const th = Math.max(1, Number(targetHeight) || 1);
  const scale = mode === "contain"
    ? Math.min(tw / sw, th / sh)
    : Math.max(tw / sw, th / sh);
  const width = sw * scale;
  const height = sh * scale;
  return { x: (tw - width) / 2, y: (th - height) / 2, width, height };
}
