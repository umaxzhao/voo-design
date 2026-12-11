/**
 * "Is this a photo or flat line art?" heuristic for the Vectorize menu.
 *
 * The answer only drives a short, non-blocking hint next to the Fill/Line
 * choice, so this stays deliberately small and runs on a downscaled RGBA
 * sample (the taskbar draws the selected bitmap into a 64 x 64 canvas).
 *
 * Four cheap signals separate the two families:
 * - palette size: photos mix many shades, line art uses few inks;
 * - chroma: line art is usually monochrome, photos carry colour;
 * - soft edges: photos fade through mid-tone gradients, while line art is
 *   mostly flat with a sparse set of crisp, high-contrast boundaries;
 * - palette spread: line art sits on one flat ground colour, a photo's
 *   pixels are distributed over many buckets instead of one dominant one.
 */

const BUCKET_BITS = 4;
const BUCKET_SHIFT = 8 - BUCKET_BITS;
const BUCKET_SIDE = 1 << BUCKET_BITS;
const BUCKET_COUNT = BUCKET_SIDE ** 3;

/** Neighbouring luminance difference below this is a flat area. */
const FLAT_EDGE = 8;
/** Above this the boundary is crisp ink rather than a soft photo edge. */
const STRONG_EDGE = 96;

const PHOTO_SCORE_THRESHOLD = 0.5;
const MIN_COLOURS = 8;
const COLOUR_SPAN = 40;
const CHROMA_SPAN = 24;
const SOFT_SHARE_FLOOR = 0.3;
const SOFT_SHARE_SPAN = 0.4;
const DOMINANT_SHARE_CEILING = 0.6;
const DOMINANT_SHARE_SPAN = 0.3;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * @param {{ data: Uint8Array|Uint8ClampedArray, width: number, height: number }} input
 *   RGBA pixels, row-major, `width * height * 4` bytes.
 * @returns {{
 *   kind: "photo"|"line-art",
 *   photoScore: number,
 *   colourCount: number,
 *   edgeDensity: number,
 *   softEdgeShare: number,
 *   chroma: number,
 *   dominantShare: number,
 * } | null} `null` when the sample is missing or malformed.
 */
export function classifyVectorizeSource(input) {
  const { data, width, height } = input ?? {};
  if (!data || typeof data.length !== "number") return null;
  if (!(width > 0) || !(height > 0)) return null;
  if (data.length !== width * height * 4) return null;

  const counts = new Uint16Array(BUCKET_COUNT);
  let colourCount = 0;
  let dominant = 0;
  let chromaTotal = 0;
  let opaque = 0;
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    if (data[offset + 3] < 32) continue;
    opaque += 1;
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    chromaTotal += Math.max(red, green, blue) - Math.min(red, green, blue);
    const bucket =
      ((red >> BUCKET_SHIFT) << (BUCKET_BITS * 2)) |
      ((green >> BUCKET_SHIFT) << BUCKET_BITS) |
      (blue >> BUCKET_SHIFT);
    if (!counts[bucket]) colourCount += 1;
    counts[bucket] += 1;
    if (counts[bucket] > dominant) dominant = counts[bucket];
  }
  if (!opaque) return null;

  const luminance = (offset) =>
    0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
  let edges = 0;
  let softEdges = 0;
  let compared = 0;
  for (let y = 0; y < height - 1; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      const offset = (y * width + x) * 4;
      const here = luminance(offset);
      const right = luminance(offset + 4);
      const down = luminance(offset + width * 4);
      const gradient = Math.abs(here - right) + Math.abs(here - down);
      if (gradient > FLAT_EDGE) {
        edges += 1;
        if (gradient <= STRONG_EDGE) softEdges += 1;
      }
      compared += 1;
    }
  }
  const edgeDensity = compared ? edges / compared : 0;
  const softEdgeShare = edges ? softEdges / edges : 0;
  const chroma = chromaTotal / opaque;
  const dominantShare = dominant / opaque;

  const colourScore = clamp01((colourCount - MIN_COLOURS) / COLOUR_SPAN);
  const chromaScore = clamp01(chroma / CHROMA_SPAN);
  const softEdgeScore = clamp01((softEdgeShare - SOFT_SHARE_FLOOR) / SOFT_SHARE_SPAN);
  const spreadScore = clamp01(
    (DOMINANT_SHARE_CEILING - dominantShare) / DOMINANT_SHARE_SPAN,
  );
  const photoScore =
    0.3 * colourScore + 0.2 * chromaScore + 0.3 * softEdgeScore + 0.2 * spreadScore;

  const round = (value) => Math.round(value * 1000) / 1000;
  return {
    kind: photoScore >= PHOTO_SCORE_THRESHOLD ? "photo" : "line-art",
    photoScore: round(photoScore),
    colourCount,
    edgeDensity: round(edgeDensity),
    softEdgeShare: round(softEdgeShare),
    chroma: round(chroma),
    dominantShare: round(dominantShare),
  };
}

/**
 * The hint key for one Fill/Line choice and source family, or `null` when the
 * choice already suits the source. The hint never disables the action.
 */
export function vectorizeModeHintKey(mode, kind) {
  if (mode === "line" && kind === "photo") return "editor.vectorize.hintUseFill";
  if (mode !== "line" && kind === "line-art") return "editor.vectorize.hintUseLine";
  return null;
}
