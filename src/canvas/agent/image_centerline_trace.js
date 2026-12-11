import { traceBitmapToPaths } from "./image_trace.js";

/**
 * 位图中心线追踪 / Bitmap centerline tracing — pure computation, zero dependency.
 *
 * The outline tracer next door (`image_trace.js`) walks the boundary between a
 * solid region and the background, so every result is a closed filled shape.
 * This module answers the other question: "where is the middle of the ink?" It
 * skeletonizes the ink mask, walks the one-pixel-wide skeleton as a graph and
 * emits open/closed polylines meant to be drawn as *strokes* (no fill).
 *
 * Pipeline / 流水线:
 *   1. binarize      — alpha threshold; on transparent sources any opaque pixel
 *                      is ink, on opaque sources luminance <= threshold is ink
 *   2. downsample    — integer stride above maxPixels keeps the work bounded
 *   3. thinning      — Zhang-Suen skeletonization with an active-pixel list
 *   4. graph walk    — 8-connected skeleton -> chains between endpoints/junctions
 *   5. RDP simplify  — `detail` controls the tolerance; thin stems get a
 *                       finer tolerance than thick bodies
 *   6. bridge / corner — join collinear stroke halves, restore cut corners
 *   7. width / split — per-path stroke width from the distance transform,
 *                       splitting where the ink radius changes abruptly
 *   8. coverage      — outline the residual ink the strokes cannot reach
 *   9. cap / sort    — longest strokes first, maxPaths cap
 *
 * Output coordinates are in the original bitmap pixel space (`M`/`L`/`Z` only),
 * so the canvas tool can rescale them with `transformPathData()`. The result is
 * deterministic: no randomness, no dates, no locale-dependent sorting.
 */

/* ------------------------------------------------------------------ constants */

// 8-neighborhood in screen order: NW, N, NE, W, E, SW, S, SE.
const NEIGHBOR_DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const NEIGHBOR_DY = [-1, -1, -1, 0, 0, 1, 1, 1];
const OPPOSITE = [7, 6, 5, 4, 3, 2, 1, 0];

const BUCKET_BITS = 4;
const BUCKET_LEVELS = 1 << BUCKET_BITS;
const BUCKET_SHIFT = 8 - BUCKET_BITS;

const DEFAULT_MAX_PIXELS = 1024 * 1024;
// 4096x4096 measures ~1.8s and ~230MB peak RSS on the reference machine;
// 8192x8192 already takes ~24s, so bigger sources are refused instead of
// silently hanging a worker.
export const MAX_SOURCE_PIXELS = 32 * 1024 * 1024;
const DEFAULT_MAX_PATHS = 2000;

// Tuned on the three PGM fixtures plus real icons: 192/6 sits at the knee of
// the quality-vs-node curve (avg IoU 0.712, recall@2 0.729, ~91 nodes).
export const LINE_TRACE_DEFAULTS = Object.freeze({ threshold: 192, detail: 6 });

// The coverage pass is a bounded extra: at most this many residual contours,
// each simplified at this tolerance, are appended as thin stroke outlines.
const COVERAGE_MAX_PATHS = 8;
const COVERAGE_MIN_AREA = 3;
const COVERAGE_SIMPLIFY_TOLERANCE = 1.25;

/* --------------------------------------------------------------- public API */

/**
 * Trace an RGBA bitmap into editable stroke centerlines.
 *
 * @param {{ data: Uint8Array|Uint8ClampedArray, width: number, height: number }} input
 *   Straight (un-premultiplied) RGBA, length `width * height * 4`.
 * @param {{
 *   threshold?: number,       // 0..255 ink luminance cutoff (default 128)
 *   alphaThreshold?: number,  // 0..255 alpha cutoff (default 32)
 *   detail?: number,          // 1..10 detail knob (default 5)
 *   minLength?: number,       // drop strokes shorter than this many pixels
 *   maxPaths?: number,        // cap on returned strokes (default 2000)
 *   maxPixels?: number,       // sampling ceiling (default 1024 * 1024)
 * }} [options]
 * @returns {{
 *   width: number,
 *   height: number,
 *   color: string,
 *   paths: Array<{ d: string, length: number, closed: boolean }>,
 *   warnings: string[],
 * }}
 */
export function traceBitmapToCenterlines(input, options = {}) {
  const { data, width: rawWidth, height: rawHeight } = input ?? {};
  if (!data || typeof data.length !== "number") {
    throw new TypeError(
      "traceBitmapToCenterlines: data must be a Uint8Array/Uint8ClampedArray of RGBA pixels.",
    );
  }
  const width = normalizeDimension(rawWidth, "width");
  const height = normalizeDimension(rawHeight, "height");
  assertSourceSize(width, height, options?.maxSourcePixels);
  const expectedLength = width * height * 4;
  if (data.length !== expectedLength) {
    throw new Error(
      `traceBitmapToCenterlines: data length is ${data.length}, expected ${expectedLength} for ${width}x${height} RGBA.`,
    );
  }

  const settings = normalizeOptions(options);
  const result = { width, height, color: "#000000", paths: [], warnings: [] };
  if (width === 0 || height === 0) return result;

  const stride = chooseSampleStride(width * height, settings.maxPixels);
  if (stride > 1) {
    result.warnings.push(
      `Bitmap ${width}x${height} was sampled every ${stride}px (maxPixels=${settings.maxPixels}) to bound centerline tracing cost.`,
    );
  }
  const sampleWidth = Math.ceil(width / stride);
  const sampleHeight = Math.ceil(height / stride);

  const ink = buildInkMask(data, width, sampleWidth, sampleHeight, stride, settings);
  if (!ink.pixels) return result;

  const paddedWidth = sampleWidth + 2;
  const paddedHeight = sampleHeight + 2;
  const skeleton = ink.mask.slice();
  thinMask(skeleton, paddedWidth, paddedHeight);

  const chains = mergeChains(traceSkeleton(skeleton, paddedWidth, paddedHeight), paddedWidth);
  if (!chains.length) return result;

  const tolerance = simplifyTolerance(settings.detail);
  const minLength = settings.minLength ?? minimumLength(settings.detail);
  const inkDistance = distanceToBackground(ink.mask, paddedWidth, sampleHeight + 2);
  const radiusAt = (point) => {
    const sx = Math.max(0, Math.min(sampleWidth - 1, Math.round(point[0] / stride - 0.5)));
    const sy = Math.max(0, Math.min(sampleHeight - 1, Math.round(point[1] / stride - 0.5)));
    return inkDistance[(sy + 1) * paddedWidth + sx + 1] * stride;
  };
  const strokes = [];
  for (const chain of chains) {
    // Thin stems carry less ink, so a lost pixel there is proportionally more
    // visible. Keep them at a finer tolerance while thick bodies stay coarse.
    const radii = chain.indices.map((index) => inkDistance[index] * stride).sort((a, b) => a - b);
    const medianRadius = radii[Math.floor(radii.length / 2)] ?? 0;
    const localTolerance = medianRadius <= 3 ? tolerance * 0.5 : tolerance;
    const points = simplifyChain(
      chain.indices.map((index) => skeletonPoint(index, paddedWidth, stride)),
      chain.closed,
      localTolerance / stride,
    );
    if (points.length < 2) continue;
    const length = polylineLength(points, chain.closed);
    if (length + 1e-6 < minLength) continue;
    strokes.push({ points, closed: chain.closed });
  }
  if (!strokes.length) return result;

  const bridged = bridgeStrokes(
    strokes,
    Math.max(10, Math.min(20, Math.max(width, height) * 0.07)),
    tolerance,
  );
  const paths = [];
  for (const stroke of bridged) {
    for (const part of splitByRadius(stroke, radiusAt)) {
      const d = serializePath(part.points, part.closed);
      if (!d) continue;
      paths.push({
        d,
        length: round(polylineLength(part.points, part.closed)),
        closed: part.closed,
        strokeWidth: estimateStrokeWidth(part.points, part.closed, radiusAt),
      });
    }
  }
  if (!paths.length) return result;

  // Where even a width-aware centreline cannot reach the ink, outline the
  // residual so the editable stroke set still covers it. Bounded to the
  // largest few contours so a noisy image cannot explode the layer count.
  paths.push(...coverageStrokes(paths, ink.mask, paddedWidth, sampleWidth, sampleHeight, stride));

  paths.sort(
    (a, b) =>
      b.length - a.length ||
      (a.d < b.d ? -1 : a.d > b.d ? 1 : 0),
  );
  if (paths.length > settings.maxPaths) {
    paths.length = settings.maxPaths;
    result.warnings.push(
      `Stroke count capped at maxPaths=${settings.maxPaths}; kept the ${settings.maxPaths} longest centerlines.`,
    );
  }

  result.color = dominantInkColor(ink);
  result.paths = paths;
  return result;
}

/**
 * Refuses sources above the measured work budget. The tracer samples anything
 * above `maxPixels` down to a bounded grid, but strided reads over a
 * multi-hundred-megabyte bitmap still cost seconds; an explicit message is
 * better than a stalled worker.
 */
export function assertSourceSize(width, height, limit = MAX_SOURCE_PIXELS) {
  const pixels = width * height;
  if (pixels <= limit) return;
  const error = new RangeError(
    `traceBitmapToCenterlines: ${width}x${height} is too large (${pixels} pixels); ` +
      `the line tracer supports up to ${limit} pixels. Downscale the image before tracing.`,
  );
  error.code = "VECTORIZE_IMAGE_TOO_LARGE";
  error.width = width;
  error.height = height;
  error.limit = limit;
  throw error;
}

/* ------------------------------------------------------- option normalization */

function normalizeOptions(options) {
  const source = options && typeof options === "object" ? options : {};
  return {
    threshold: clampInteger(source.threshold, 0, 255, LINE_TRACE_DEFAULTS.threshold),
    alphaThreshold: clampInteger(source.alphaThreshold, 0, 255, 32),
    detail: clampInteger(source.detail, 1, 10, LINE_TRACE_DEFAULTS.detail),
    minLength: clampNumber(source.minLength, 0, Number.MAX_SAFE_INTEGER, null),
    maxPaths: clampInteger(source.maxPaths, 1, 100000, DEFAULT_MAX_PATHS),
    maxPixels: clampNumber(source.maxPixels, 1, Number.MAX_SAFE_INTEGER, DEFAULT_MAX_PIXELS),
  };
}

function normalizeDimension(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`traceBitmapToCenterlines: ${label} must be a finite number.`);
  }
  if (value < 0) {
    throw new RangeError(`traceBitmapToCenterlines: ${label} must not be negative.`);
  }
  return Math.floor(value);
}

function clampInteger(value, min, max, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

function clampNumber(value, min, max, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function chooseSampleStride(pixelCount, maxPixels) {
  if (pixelCount <= maxPixels) return 1;
  return Math.max(2, Math.ceil(Math.sqrt(pixelCount / maxPixels)));
}

/** Higher detail keeps more vertices and shorter strokes. */
function simplifyTolerance(detail) {
  return 0.5 + (10 - detail) * 0.25;
}

function minimumLength(detail) {
  return 2 + (10 - detail) * 0.5;
}

/* ----------------------------------------------------------- ink binarization */

/**
 * Builds the padded binary ink mask.
 *
 * A source with a transparent background already separates subject from paper,
 * so every opaque pixel is ink there. Opaque sources (a scan, a screenshot, a
 * white page) fall back to luminance: dark pixels are ink, bright ones paper.
 */
function buildInkMask(data, width, sampleWidth, sampleHeight, stride, settings) {
  const pixelCount = sampleWidth * sampleHeight;
  let transparent = 0;
  for (let sy = 0; sy < sampleHeight; sy += 1) {
    for (let sx = 0; sx < sampleWidth; sx += 1) {
      if (data[(sy * stride * width + sx * stride) * 4 + 3] < settings.alphaThreshold) {
        transparent += 1;
      }
    }
  }
  const useAlphaOnly = transparent > pixelCount * 0.01;
  const paddedWidth = sampleWidth + 2;
  const mask = new Uint8Array(paddedWidth * (sampleHeight + 2));
  const counts = new Int32Array(BUCKET_LEVELS * BUCKET_LEVELS * BUCKET_LEVELS);
  const sumR = new Float64Array(counts.length);
  const sumG = new Float64Array(counts.length);
  const sumB = new Float64Array(counts.length);
  let pixels = 0;

  for (let sy = 0; sy < sampleHeight; sy += 1) {
    const rowOffset = sy * stride * width;
    for (let sx = 0; sx < sampleWidth; sx += 1) {
      const offset = (rowOffset + sx * stride) * 4;
      const alpha = data[offset + 3];
      if (alpha < settings.alphaThreshold) continue;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      if (!useAlphaOnly) {
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luminance > settings.threshold) continue;
      }
      mask[(sy + 1) * paddedWidth + sx + 1] = 1;
      const key =
        ((r >> BUCKET_SHIFT) << (BUCKET_BITS * 2)) |
        ((g >> BUCKET_SHIFT) << BUCKET_BITS) |
        (b >> BUCKET_SHIFT);
      counts[key] += 1;
      sumR[key] += r;
      sumG[key] += g;
      sumB[key] += b;
      pixels += 1;
    }
  }

  return { mask, paddedWidth, pixels, counts, sumR, sumG, sumB };
}

function dominantInkColor(ink) {
  let best = -1;
  for (let key = 0; key < ink.counts.length; key += 1) {
    if (ink.counts[key] > 0 && (best === -1 || ink.counts[key] > ink.counts[best])) best = key;
  }
  if (best === -1) return "#000000";
  const count = ink.counts[best];
  return rgbToHex(
    Math.round(ink.sumR[best] / count),
    Math.round(ink.sumG[best] / count),
    Math.round(ink.sumB[best] / count),
  );
}

/* --------------------------------------------------------------- thinning */

/**
 * Zhang-Suen thinning of a padded binary mask (mutates `mask` in place).
 *
 * Only pixels on the current boundary are examined: after each sub-iteration
 * the next candidate list is the surviving candidates plus the neighbors of the
 * pixels that were just removed. That keeps a thick blob at O(perimeter) work
 * per round instead of O(area), while still running the standard two-pass
 * Zhang-Suen tests that guarantee an 8-connected, one-pixel-wide result.
 */
export function thinMask(mask, width, height) {
  const marks = new Int32Array(width * height);
  let generation = 0;
  let candidates = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      if (mask[y * width + x]) candidates.push(y * width + x);
    }
  }

  for (;;) {
    let changed = false;
    for (let step = 0; step < 2; step += 1) {
      const remove = [];
      for (const index of candidates) {
        if (!mask[index]) continue;
        if (shouldThin(mask, width, index, step)) remove.push(index);
      }
      if (remove.length) {
        changed = true;
        for (const index of remove) mask[index] = 0;
      }
      generation += 1;
      const next = [];
      // A surviving candidate must be re-tested: the other sub-iteration uses
      // different conditions even when its neighborhood did not change.
      for (const index of candidates) {
        if (mask[index] && marks[index] !== generation) {
          marks[index] = generation;
          next.push(index);
        }
      }
      for (const index of remove) {
        for (let k = 0; k < 8; k += 1) {
          const neighbor = index + NEIGHBOR_DY[k] * width + NEIGHBOR_DX[k];
          if (mask[neighbor] && marks[neighbor] !== generation) {
            marks[neighbor] = generation;
            next.push(neighbor);
          }
        }
      }
      candidates = next;
    }
    if (!changed) return mask;
  }
}

function shouldThin(mask, width, index, step) {
  const p2 = mask[index - width];
  const p3 = mask[index - width + 1];
  const p4 = mask[index + 1];
  const p5 = mask[index + width + 1];
  const p6 = mask[index + width];
  const p7 = mask[index + width - 1];
  const p8 = mask[index - 1];
  const p9 = mask[index - width - 1];

  const neighbors = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
  if (neighbors < 2 || neighbors > 6) return false;

  let transitions = 0;
  if (p2 === 0 && p3 === 1) transitions += 1;
  if (p3 === 0 && p4 === 1) transitions += 1;
  if (p4 === 0 && p5 === 1) transitions += 1;
  if (p5 === 0 && p6 === 1) transitions += 1;
  if (p6 === 0 && p7 === 1) transitions += 1;
  if (p7 === 0 && p8 === 1) transitions += 1;
  if (p8 === 0 && p9 === 1) transitions += 1;
  if (p9 === 0 && p2 === 1) transitions += 1;
  if (transitions !== 1) return false;

  if (step === 0) {
    return p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0;
  }
  return p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0;
}

/* ------------------------------------------------------------ skeleton graph */

/**
 * Splits the skeleton into chains between endpoints/junctions, then drains the
 * remaining pure cycles. Every chain is a list of padded pixel indices.
 */
function traceSkeleton(mask, width, height) {
  const degree = new Uint8Array(width * height);
  const skeleton = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      if (!mask[index]) continue;
      skeleton.push(index);
      let count = 0;
      for (let k = 0; k < 8; k += 1) {
        if (mask[index + NEIGHBOR_DY[k] * width + NEIGHBOR_DX[k]]) count += 1;
      }
      degree[index] = count;
    }
  }

  const visited = new Uint8Array(width * height * 8);
  const chains = [];
  const neighborAt = (index, direction) =>
    index + NEIGHBOR_DY[direction] * width + NEIGHBOR_DX[direction];

  const walk = (start, firstDirection) => {
    const first = neighborAt(start, firstDirection);
    visited[start * 8 + firstDirection] = 1;
    visited[first * 8 + OPPOSITE[firstDirection]] = 1;
    const indices = [start, first];
    let previous = start;
    let current = first;
    let closed = false;
    while (degree[current] === 2) {
      let next = -1;
      let direction = -1;
      for (let k = 0; k < 8; k += 1) {
        const neighbor = neighborAt(current, k);
        if (!mask[neighbor] || neighbor === previous || visited[current * 8 + k]) continue;
        next = neighbor;
        direction = k;
        break;
      }
      if (next < 0) break;
      visited[current * 8 + direction] = 1;
      visited[next * 8 + OPPOSITE[direction]] = 1;
      indices.push(next);
      previous = current;
      current = next;
      if (current === start) {
        closed = true;
        indices.pop();
        break;
      }
    }
    if (indices.length >= 2) chains.push({ indices, closed });
  };

  for (const index of skeleton) {
    if (degree[index] === 2) continue;
    for (let k = 0; k < 8; k += 1) {
      if (mask[neighborAt(index, k)] && !visited[index * 8 + k]) walk(index, k);
    }
  }
  for (const index of skeleton) {
    if (degree[index] !== 2) continue;
    for (let k = 0; k < 8; k += 1) {
      if (!visited[index * 8 + k] && mask[neighborAt(index, k)]) {
        walk(index, k);
        break;
      }
    }
  }
  return chains;
}

function skeletonPoint(index, paddedWidth, stride) {
  const x = (index % paddedWidth) - 1;
  const y = Math.floor(index / paddedWidth) - 1;
  return [(x + 0.5) * stride, (y + 0.5) * stride];
}

/**
 * Thinning a thick corner leaves a small junction cluster, so the raw graph is
 * split into many tiny chains there. This pass pairs chain ends that sit on the
 * same cluster, preferring the straightest continuation (lowest dot product of
 * the two tangents, which both point away from the junction into their chain).
 * A T-junction therefore keeps its through-line and leaves the stem alone.
 */
function mergeChains(chains, width) {
  const closed = chains.filter((chain) => chain.closed);
  let open = chains.filter((chain) => !chain.closed && chain.indices.length >= 2);
  for (let pass = 0; pass < 8; pass += 1) {
    const endpoints = [];
    open.forEach((chain, chainIndex) => {
      endpoints.push(endpointOf(chain, chainIndex, 0, width));
      endpoints.push(endpointOf(chain, chainIndex, 1, width));
    });
    // Junction pixels of a thick corner form a small connected blob, so group
    // ends transitively (a pair may be 2px apart while still in one blob).
    const parent = endpoints.map((_, index) => index);
    const find = (index) => (parent[index] === index ? index : (parent[index] = find(parent[index])));
    for (let i = 0; i < endpoints.length; i += 1) {
      for (let j = i + 1; j < endpoints.length; j += 1) {
        if (chebyshev(endpoints[i], endpoints[j]) <= 2) parent[find(i)] = find(j);
      }
    }
    const groups = new Map();
    endpoints.forEach((_, index) => {
      const root = find(index);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(index);
    });
    // A chain whose two ends sit in the same blob is just internal skeleton
    // noise from the corner; the real branches are paired directly instead.
    const internal = new Set();
    open.forEach((_, chainIndex) => {
      if (find(chainIndex * 2) === find(chainIndex * 2 + 1)) internal.add(chainIndex);
    });

    const pairs = [];
    for (const members of groups.values()) {
      const available = members.filter((index) => !internal.has(endpoints[index].chainIndex));
      const used = new Set();
      for (let i = 0; i < available.length; i += 1) {
        const a = available[i];
        if (used.has(a)) continue;
        let best = -1;
        let bestScore = 0.5; // merge only near-perpendicular or straighter joins
        for (let j = i + 1; j < available.length; j += 1) {
          const b = available[j];
          if (used.has(b) || endpoints[b].chainIndex === endpoints[a].chainIndex) continue;
          const score =
            endpoints[a].tangent[0] * endpoints[b].tangent[0] +
            endpoints[a].tangent[1] * endpoints[b].tangent[1];
          if (score < bestScore) {
            bestScore = score;
            best = b;
          }
        }
        if (best === -1) continue;
        used.add(a);
        used.add(best);
        pairs.push([endpoints[a], endpoints[best]]);
      }
    }
    if (!pairs.length) break;

    const replace = new Map();
    for (const [a, b] of pairs) {
      if (replace.has(a.chainIndex) || replace.has(b.chainIndex)) continue;
      const merged = joinChains(open[a.chainIndex], a.side, open[b.chainIndex], b.side, width);
      replace.set(a.chainIndex, merged);
      replace.set(b.chainIndex, null);
    }
    const next = [];
    open.forEach((chain, index) => {
      if (!replace.has(index)) {
        if (!internal.has(index)) next.push(chain);
      } else if (replace.get(index)) next.push(replace.get(index));
    });
    open = next;
  }
  for (const chain of open) {
    const indices = chain.indices;
    if (indices.length > 2 && chebyshevAt(indices[0], indices[indices.length - 1], width) <= 1) {
      if (indices[0] === indices[indices.length - 1]) indices.pop();
      chain.closed = true;
    }
  }
  return [...closed, ...open];
}

function endpointOf(chain, chainIndex, side, width) {
  const indices = chain.indices;
  const pixel = side === 0 ? indices[0] : indices[indices.length - 1];
  const inward = side === 0 ? indices[1] : indices[indices.length - 2];
  const px = pixel % width;
  const py = Math.floor(pixel / width);
  const ix = inward % width;
  const iy = Math.floor(inward / width);
  return { chainIndex, side, pixel, x: px, y: py, tangent: unit(ix - px, iy - py) };
}

function unit(x, y) {
  const length = Math.hypot(x, y);
  return length ? [x / length, y / length] : [0, 0];
}

function chebyshev(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function chebyshevAt(a, b, width) {
  return Math.max(
    Math.abs((a % width) - (b % width)),
    Math.abs(Math.floor(a / width) - Math.floor(b / width)),
  );
}

/** Orients both chains so their junction end meets, then concatenates them. */
function joinChains(first, firstSide, second, secondSide, width) {
  const a = firstSide === 1 ? first.indices.slice() : first.indices.slice().reverse();
  const b = secondSide === 0 ? second.indices.slice() : second.indices.slice().reverse();
  const junction = cornerBetween(a, b, width);
  const tail = a[a.length - 1] === b[0] ? b.slice(1) : b;
  return {
    indices: junction === null ? a.concat(tail) : a.concat([junction], tail),
    closed: false,
  };
}

/**
 * The sharp corner where the two tangent lines meet. A thick corner's skeleton
 * blob connects the branches with a diagonal shortcut; putting the geometric
 * corner back keeps a right angle a right angle. Returns null for a smooth
 * continuation or when the corner would sit far away from the junction.
 */
function cornerBetween(a, b, width) {
  if (a.length < 2 || b.length < 2) return null;
  const end = a[a.length - 1];
  const before = a[a.length - 2];
  const start = b[0];
  const after = b[1];
  const ax = (end % width) - (before % width);
  const ay = Math.floor(end / width) - Math.floor(before / width);
  const bx = (after % width) - (start % width);
  const by = Math.floor(after / width) - Math.floor(start / width);
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (!la || !lb) return null;
  const dot = (ax * bx + ay * by) / (la * lb);
  if (dot > 0.7 || dot < -0.7) return null;
  const denominator = ax * by - ay * bx;
  if (Math.abs(denominator) < 1e-6) return null;
  const sx = (start % width) - (end % width);
  const sy = Math.floor(start / width) - Math.floor(end / width);
  const t = (sx * by - sy * bx) / denominator;
  const cx = (end % width) + t * ax;
  const cy = Math.floor(end / width) + t * ay;
  const d1 = Math.hypot(cx - (end % width), cy - Math.floor(end / width));
  const d2 = Math.hypot(cx - (start % width), cy - Math.floor(start / width));
  if (d1 > 6 || d2 > 6) return null;
  const cxr = Math.round(cx);
  const cyr = Math.round(cy);
  const index = cyr * width + cxr;
  if (index === end || index === start) return null;
  return index;
}

/**
 * Joins stroke ends that are close and point at each other (a near-straight
 * continuation). Skeleton junctions and thick corners can leave a few pixels
 * of gap between two halves of the same visual line; bridging them turns the
 * fragments into one editable stroke instead of a dashed one.
 */
function bridgeStrokes(strokes, maxGap, simplifyTolerance) {
  const tolerance = Math.max(0.4, simplifyTolerance * 0.6);
  let items = strokes.map((stroke) => ({ points: stroke.points.slice(), closed: stroke.closed }));
  for (let pass = 0; pass < 6; pass += 1) {
    const ends = [];
    items.forEach((item, index) => {
      if (item.closed || item.points.length < 2) return;
      ends.push({
        index,
        side: 0,
        point: item.points[0],
        tangent: unit(item.points[0][0] - item.points[1][0], item.points[0][1] - item.points[1][1]),
      });
      const last = item.points.length - 1;
      ends.push({
        index,
        side: 1,
        point: item.points[last],
        tangent: unit(item.points[last][0] - item.points[last - 1][0], item.points[last][1] - item.points[last - 1][1]),
      });
    });
    const candidates = [];
    for (let i = 0; i < ends.length; i += 1) {
      for (let j = i + 1; j < ends.length; j += 1) {
        const distance = Math.hypot(
          ends[i].point[0] - ends[j].point[0],
          ends[i].point[1] - ends[j].point[1],
        );
        if (distance > maxGap) continue;
        const dot =
          ends[i].tangent[0] * ends[j].tangent[0] +
          ends[i].tangent[1] * ends[j].tangent[1];
        if (dot > -0.7) continue;
        candidates.push({ a: ends[i], b: ends[j], score: distance + 8 * (1 + dot) });
      }
    }
    if (!candidates.length) break;
    candidates.sort((left, right) => left.score - right.score);
    const used = new Set();
    const merges = [];
    for (const candidate of candidates) {
      if (used.has(candidate.a.index) || used.has(candidate.b.index)) continue;
      used.add(candidate.a.index);
      used.add(candidate.b.index);
      merges.push(candidate);
    }
    if (!merges.length) break;
    const dead = new Set();
    const added = [];
    for (const merge of merges) {
      if (merge.a.index === merge.b.index) {
        if (Math.hypot(merge.a.point[0] - merge.b.point[0], merge.a.point[1] - merge.b.point[1]) >= 10) {
          items[merge.a.index].closed = true;
        }
        continue;
      }
      const first = items[merge.a.index].points.slice();
      const second = items[merge.b.index].points.slice();
      if (merge.a.side === 0) first.reverse();
      if (merge.b.side === 1) second.reverse();
      dead.add(merge.a.index);
      dead.add(merge.b.index);
      added.push({ points: rdp(first.concat(second), tolerance), closed: false });
    }
    items = items.filter((_, index) => !dead.has(index)).concat(added);
  }
  for (const item of items) {
    if (item.closed || item.points.length < 3) continue;
    const first = item.points[0];
    const last = item.points[item.points.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1.5) {
      item.closed = true;
      if (first[0] === last[0] && first[1] === last[1]) item.points.pop();
    }
  }
  return items;
}

/** Dense 1px samples along a stroke, carrying the local ink radius. */
function sampleStroke(points, closed, radiusAt, spacing = 1) {
  const samples = [];
  const segments = closed ? points.length : points.length - 1;
  for (let i = 0; i < segments; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(length / spacing));
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      const point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      samples.push({ point, radius: radiusAt(point), segment: i, t });
    }
  }
  const last = closed ? points[0] : points[points.length - 1];
  samples.push({ point: last.slice(), radius: radiusAt(last), segment: segments, t: 1 });
  return samples;
}

/** Median ink diameter along a path, from the distance transform. */
function estimateStrokeWidth(points, closed, radiusAt) {
  const radii = sampleStroke(points, closed, radiusAt).map((sample) => sample.radius);
  radii.sort((a, b) => a - b);
  const medianRadius = radii[Math.floor(radii.length / 2)] ?? 1;
  return Math.max(1, Math.round((2 * medianRadius - 0.5) * 10) / 10);
}

/**
 * Splits an open stroke where the ink radius changes abruptly, so a hairline
 * stem joined to a fat blob does not inherit the blob's width.
 */
function splitByRadius(stroke, radiusAt, depth = 0) {
  if (stroke.closed || depth >= 3 || stroke.points.length < 2) return [stroke];
  const samples = sampleStroke(stroke.points, false, radiusAt);
  if (samples.length < 8) return [stroke];
  const radii = samples.map((sample) => sample.radius);
  // Robust percentiles: end-of-stroke distance-transform dips are not a real
  // width change, and a split there would only add a dangling stub.
  const sorted = radii.slice().sort((a, b) => a - b);
  const smallest = sorted[Math.floor(sorted.length * 0.1)] ?? sorted[0];
  const largest = sorted[Math.floor(sorted.length * 0.9)] ?? sorted[sorted.length - 1];
  if (largest - smallest < 3 || largest / Math.max(0.5, smallest) < 2.5) return [stroke];
  // Split where the radius crosses the geometric mean between the thin and
  // thick halves; this follows a gradual taper better than a sliding window.
  const target = Math.sqrt(smallest * largest);
  let split = -1;
  for (let i = 1; i < radii.length; i += 1) {
    if (radii[i - 1] < target && radii[i] >= target) {
      split = i;
      break;
    }
  }
  if (split < 0 || split >= samples.length - 1) return [stroke];
  const cut = samples[split];
  const first = stroke.points.slice(0, cut.segment + 1);
  if (cut.t > 0) first.push(cut.point);
  const second = cut.t < 1 ? [cut.point, ...stroke.points.slice(cut.segment + 1)] : stroke.points.slice(cut.segment);
  if (first.length < 2 || second.length < 2) return [stroke];
  return [
    ...splitByRadius({ points: first, closed: false }, radiusAt, depth + 1),
    ...splitByRadius({ points: second, closed: false }, radiusAt, depth + 1),
  ];
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function distanceToBackground(mask, width, height) {
  const INF = 1e9;
  const distance = new Float64Array(width * height);
  for (let i = 0; i < distance.length; i += 1) distance[i] = mask[i] ? INF : 0;
  const straight = 1;
  const diagonal = Math.SQRT2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (i > 0) distance[i] = Math.min(distance[i], distance[i - 1] + straight);
      if (x > 0 && y > 0) distance[i] = Math.min(distance[i], distance[i - width - 1] + diagonal);
      if (y > 0) distance[i] = Math.min(distance[i], distance[i - width] + straight);
      if (x < width - 1 && y > 0) distance[i] = Math.min(distance[i], distance[i - width + 1] + diagonal);
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const i = y * width + x;
      if (x < width - 1) distance[i] = Math.min(distance[i], distance[i + 1] + straight);
      if (x < width - 1 && y < height - 1) distance[i] = Math.min(distance[i], distance[i + width + 1] + diagonal);
      if (y < height - 1) distance[i] = Math.min(distance[i], distance[i + width] + straight);
      if (x > 0 && y < height - 1) distance[i] = Math.min(distance[i], distance[i + width - 1] + diagonal);
    }
  }
  return distance;
}

/**
 * Secondary pass: rasterize the current strokes at their estimated width,
 * subtract that from the ink and trace the remaining band as thin outlines.
 * The result is still plain editable stroke paths, just marked `coverage`.
 */
function coverageStrokes(paths, inkMask, paddedWidth, sampleWidth, sampleHeight, stride) {
  // A single clean stroke (a straight line, a rectangle outline) is already
  // fully explained; only multi-stroke artwork gets a coverage pass. This is
  // also what keeps simple straight-line input byte-identical.
  if (paths.length < 3) return [];
  const rendered = new Uint8Array(sampleWidth * sampleHeight);
  for (const path of paths) {
    const points = parsePathPoints(path.d);
    if (path.closed && points.length > 1) points.push(points[0]);
    const radius = Math.max(0.5, (path.strokeWidth ?? 1) / 2);
    for (let i = 1; i < points.length; i += 1) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        paintDisk(
          rendered,
          sampleWidth,
          sampleHeight,
          (ax + (bx - ax) * t) / stride - 0.5,
          (ay + (by - ay) * t) / stride - 0.5,
          radius / stride,
        );
      }
    }
  }

  const residual = new Uint8ClampedArray(sampleWidth * sampleHeight * 4);
  const residualMask = new Uint8Array(sampleWidth * sampleHeight);
  let residualPixels = 0;
  for (let y = 0; y < sampleHeight; y += 1) {
    for (let x = 0; x < sampleWidth; x += 1) {
      if (!inkMask[(y + 1) * paddedWidth + x + 1] || rendered[y * sampleWidth + x]) continue;
      residual[(y * sampleWidth + x) * 4 + 3] = 255;
      residualMask[y * sampleWidth + x] = 1;
      residualPixels += 1;
    }
  }
  if (residualPixels < 8) return [];
  // Depth of the residual band: a coverage outline on the edge of a 1px band
  // has depth 1, a 3px band has depth ~2. Width is the band diameter.
  const residualDepth = distanceToBackground(residualMask, sampleWidth, sampleHeight);

  const traced = traceBitmapToPaths(
    { data: residual, width: sampleWidth, height: sampleHeight },
    {
      maxColors: 1,
      minArea: COVERAGE_MIN_AREA,
      simplifyTolerance: COVERAGE_SIMPLIFY_TOLERANCE,
      maxPaths: COVERAGE_MAX_PATHS,
    },
  );
  const strokes = [];
  for (const layer of traced.layers) {
    for (const path of layer.paths) {
      const scaled = path.d.replace(
        /([ML])\s*(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)/gi,
        (_match, letter, rawX, rawY) =>
          `${letter}${round(Number(rawX) * stride)},${round(Number(rawY) * stride)}`,
      );
      const points = parsePathPoints(path.d);
      // Median depth of the residual pixels enclosed by this contour, not just
      // its boundary (the boundary itself always has depth 1).
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      const minX = Math.max(0, Math.floor(Math.min(...xs)));
      const maxX = Math.min(sampleWidth - 1, Math.ceil(Math.max(...xs)));
      const minY = Math.max(0, Math.floor(Math.min(...ys)));
      const maxY = Math.min(sampleHeight - 1, Math.ceil(Math.max(...ys)));
      const depths = [];
      for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          if (residualMask[y * sampleWidth + x]) depths.push(residualDepth[y * sampleWidth + x]);
        }
      }
      if (!depths.length) {
        for (const [x, y] of points) {
          const sx = Math.max(0, Math.min(sampleWidth - 1, Math.floor(x)));
          const sy = Math.max(0, Math.min(sampleHeight - 1, Math.floor(y)));
          depths.push(residualDepth[sy * sampleWidth + sx]);
        }
      }
      strokes.push({
        d: scaled,
        length: 0,
        closed: true,
        strokeWidth: coverageStrokeWidth(depths, stride),
        coverage: true,
      });
    }
  }
  return strokes;
}

/** Coverage stroke diameter from the median residual-band depth. */
export function coverageStrokeWidth(depths, stride = 1) {
  const sorted = depths.slice().sort((a, b) => a - b);
  const medianDepth = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return Math.max(1, round(2 * medianDepth * stride));
}

function paintDisk(mask, width, height, cx, cy, radius) {
  const r = Math.ceil(radius);
  for (let y = Math.max(0, Math.floor(cy) - r); y <= Math.min(height - 1, Math.ceil(cy) + r); y += 1) {
    for (let x = Math.max(0, Math.floor(cx) - r); x <= Math.min(width - 1, Math.ceil(cx) + r); x += 1) {
      const dx = x - Math.floor(cx);
      const dy = y - Math.floor(cy);
      if (dx * dx + dy * dy <= radius * radius) mask[y * width + x] = 1;
    }
  }
}

function parsePathPoints(d) {
  const numbers = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const points = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) points.push([numbers[i], numbers[i + 1]]);
  return points;
}

/* --------------------------------------------------------------- geometry */

function simplifyChain(points, closed, tolerance) {
  const deduped = dedupeConsecutive(points);
  if (deduped.length <= 2) return deduped;
  if (tolerance <= 0) return closed ? removeCollinearClosed(deduped) : deduped;
  if (!closed) return rdp(deduped, tolerance);
  const simplified = simplifyClosed(deduped, tolerance);
  return removeCollinearClosed(simplified);
}

function dedupeConsecutive(points) {
  const out = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
  }
  return out;
}

/** Closed-loop RDP: split at the vertex farthest from the first, simplify both chains. */
function simplifyClosed(points, tolerance) {
  if (points.length <= 3) return points.slice();
  const origin = points[0];
  let far = 0;
  let farDistance = -1;
  for (let i = 1; i < points.length; i += 1) {
    const dx = points[i][0] - origin[0];
    const dy = points[i][1] - origin[1];
    const distance = dx * dx + dy * dy;
    if (distance > farDistance) {
      farDistance = distance;
      far = i;
    }
  }
  if (far <= 0) return points.slice();
  const head = rdp(points.slice(0, far + 1), tolerance);
  const tail = rdp([...points.slice(far), origin], tolerance);
  const merged = head.concat(tail.slice(1, -1));
  return merged.length >= 3 ? merged : points.slice();
}

function rdp(points, tolerance) {
  if (points.length <= 2) return points.slice();
  const toleranceSquared = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    const ax = points[start][0];
    const ay = points[start][1];
    const bx = points[end][0];
    const by = points[end][1];
    let maxDistance = -1;
    let maxIndex = -1;
    for (let i = start + 1; i < end; i += 1) {
      const distance = pointSegmentDistanceSquared(points[i][0], points[i][1], ax, ay, bx, by);
      if (distance > maxDistance) {
        maxDistance = distance;
        maxIndex = i;
      }
    }
    if (maxIndex !== -1 && maxDistance > toleranceSquared) {
      keep[maxIndex] = 1;
      stack.push([start, maxIndex], [maxIndex, end]);
    }
  }
  return points.filter((_, index) => keep[index]);
}

function pointSegmentDistanceSquared(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lengthSquared;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * dx - px;
  const qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

function removeCollinearClosed(points) {
  if (points.length <= 3) return points;
  const kept = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[(i + points.length - 1) % points.length];
    const next = points[(i + 1) % points.length];
    const cross =
      (points[i][0] - prev[0]) * (next[1] - prev[1]) -
      (points[i][1] - prev[1]) * (next[0] - prev[0]);
    if (cross !== 0) kept.push(points[i]);
  }
  return kept.length >= 3 ? kept : points;
}

function polylineLength(points, closed) {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  if (closed && points.length > 2) {
    length += Math.hypot(
      points[0][0] - points[points.length - 1][0],
      points[0][1] - points[points.length - 1][1],
    );
  }
  return length;
}

/* ------------------------------------------------------------------ output */

function serializePath(points, closed) {
  if (points.length < 2) return "";
  let d = `M${format(points[0][0])},${format(points[0][1])}`;
  for (let i = 1; i < points.length; i += 1) {
    d += `L${format(points[i][0])},${format(points[i][1])}`;
  }
  return closed ? `${d}Z` : d;
}

function format(value) {
  return String(Math.round(value * 100) / 100);
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function rgbToHex(r, g, b) {
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
}

function hexByte(value) {
  const clamped = Math.max(0, Math.min(255, Math.round(value)));
  return clamped < 16 ? `0${clamped.toString(16)}` : clamped.toString(16);
}
