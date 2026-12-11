/**
 * Cheap "is this a photo or flat line art?" heuristic for the Vectorize menu.
 *
 * Photographs tend to have many distinct colours and softer, lower-contrast
 * edges; flat line art has few colours and crisp black/white boundaries. The
 * result only drives a non-blocking hint, so the classifier stays deliberately
 * small and works on a downscaled RGBA sample.
 */

const BUCKET_BITS = 4;
const BUCKET_SHIFT = 8 - BUCKET_BITS;
const BUCKET_COUNT = (1 << BUCKET_BITS) ** 3;
const EDGE_THRESHOLD = 32;

/**
 * @param {{ data: Uint8Array|Uint8ClampedArray, width: number, height: number }} input
 * @returns {{ kind: "photo"|"line-art", photoScore: number, colourCount: number, edgeDensity: number } | null}
 */
export function classifyVectorizeSource(input) {
  const { data, width, height } = input ?? {};
  if (!data || typeof data.length !== "number" || !(width > 0) || !(height > 0)) return null;
  if (data.length !== width * height * 4) return null;

  const buckets = new Uint8Array(BUCKET_COUNT);
  let colourCount = 0;
  for (let i = 0; i < width * height; i += 1) {
    const offset = i * 4;
    if (data[offset + 3] < 32) continue;
    const key =
      ((data[offset] >> BUCKET_SHIFT) << (BUCKET_BITS * 2)) |
      ((data[offset + 1] >> BUCKET_SHIFT) << BUCKET_BITS) |
      (data[offset + 2] >> BUCKET_SHIFT);
    if (!buckets[key]) {
      buckets[key] = 1;
      colourCount += 1;
    }
  }

  const luminance = (offset) =>
    0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
  let edges = 0;
  let compared = 0;
  for (let y = 0; y < height - 1; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      const offset = (y * width + x) * 4;
      const here = luminance(offset);
      const right = luminance(offset + 4);
      const down = luminance(offset + width * 4);
      if (Math.abs(here - right) + Math.abs(here - down) > EDGE_THRESHOLD) edges += 1;
      compared += 1;
    }
  }
  const edgeDensity = compared ? edges / compared : 0;

  // Many colours push strongly toward photo; crisp edges push back toward
  // line art. 64 colour buckets already saturate the colour term.
  const colourScore = Math.min(1, Math.log2(Math.max(1, colourCount)) / 6);
  const edgeScore = 1 - Math.min(1, edgeDensity / 0.35);
  const photoScore = 0.7 * colourScore + 0.3 * edgeScore;

  return {
    kind: photoScore >= 0.5 ? "photo" : "line-art",
    photoScore: Math.round(photoScore * 1000) / 1000,
    colourCount,
    edgeDensity: Math.round(edgeDensity * 1000) / 1000,
  };
}

/** The hint to show for a mode/source pair, or null when they already agree. */
export function vectorizeModeHintKey(mode, kind) {
  if (mode === "line" && kind === "photo") return "editor.vectorize.hintUseFill";
  if (mode !== "line" && kind === "line-art") return "editor.vectorize.hintUseLine";
  return null;
}
