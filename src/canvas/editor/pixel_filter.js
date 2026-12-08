/**
 * One-click Photoshop-style pixel filters for the CPU adjustment path.
 *
 * Pure functions over RGBA buffers — no canvas, no GL, no React. Unlike the
 * tone categories these have no GLSL twin: when any of them is active the
 * whole frame runs through `applyAdjustments` in scene_renderer.js, which the
 * tone LUT flags via `cpuOnly`. Each function clamps into the Uint8ClampedArray
 * it is handed and returns it, in place.
 */

/** The largest block a pixelate at value 100 can produce, in px. */
const MAX_PIXELATE_SIZE = 32;
/** Posterize levels at value 100. Photoshop's posterize runs 2-255; 32 reads
 * cleanly without banding the whole image to two shades. */
const MAX_POSTERIZE_LEVELS = 32;

/**
 * Film grain: shift each channel by a deterministic pseudo-random offset whose
 * spread grows with `amount` (0-100). Deterministic by pixel so the cached
 * frame never flickers between renders and export matches the preview.
 */
export function applyNoise(data, width, height, amount) {
  if (!(amount > 0)) return data;
  const spread = amount * 1.28;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const pixel = i / 4;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    for (let c = 0; c < 3; c += 1) {
      // A cheap integer hash of (x, y, channel) into [-1, 1].
      let n = (x * 374761393 + y * 668265263 + c * 2246822519) | 0;
      n = ((n ^ (n >> 13)) * 3266489917) | 0;
      n = (n ^ (n >> 16)) & 0xffffffff;
      const unit = (n / 0xffffffff) * 2 - 1;
      data[i + c] = Math.max(0, Math.min(255, data[i + c] + unit * spread));
    }
  }
  return data;
}

/**
 * Mosaic: replace each `size`-sized block with its average colour, where
 * `size` grows from 2 to MAX_PIXELATE_SIZE with `amount` (0-100).
 */
export function applyPixelate(data, width, height, amount, naturalWidth = width) {
  if (!(amount > 0)) return data;
  if (!Number.isFinite(amount)) return data;
  const amountC = Math.min(amount, 100);
  const scale = naturalWidth > 0 ? width / naturalWidth : 1;
  const naturalSize = Math.max(
    2,
    Math.round((amountC / 100) * (MAX_PIXELATE_SIZE - 1)) + 1,
  );
  const cell = naturalSize * scale;
  if (cell <= 1.1) return data;
  const src = Uint8ClampedArray.from(data);
  const rows = Math.ceil(height / cell);
  const cols = Math.ceil(width / cell);
  for (let rowIdx = 0; rowIdx < rows; rowIdx += 1) {
    const y0 = Math.floor(rowIdx * cell);
    const y1 = Math.min(height, Math.floor((rowIdx + 1) * cell));
    if (y1 <= y0) continue;
    for (let colIdx = 0; colIdx < cols; colIdx += 1) {
      const x0 = Math.floor(colIdx * cell);
      const x1 = Math.min(width, Math.floor((colIdx + 1) * cell));
      if (x1 <= x0) continue;
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let py = y0; py < y1; py += 1) {
        for (let px = x0; px < x1; px += 1) {
          const o = (py * width + px) * 4;
          if (src[o + 3] === 0) continue;
          r += src[o];
          g += src[o + 1];
          b += src[o + 2];
          count += 1;
        }
      }
      if (count === 0) continue;
      const avgR = r / count;
      const avgG = g / count;
      const avgB = b / count;
      for (let py = y0; py < y1; py += 1) {
        for (let px = x0; px < x1; px += 1) {
          const o = (py * width + px) * 4;
          if (data[o + 3] === 0) continue;
          data[o] = avgR;
          data[o + 1] = avgG;
          data[o + 2] = avgB;
        }
      }
    }
  }
  return data;
}

/**
 * Posterize: snap every channel to one of `levels` steps, where `levels`
 * scales from 2 to MAX_POSTERIZE_LEVELS with `amount` (0-100).
 */
export function applyPosterize(data, width, height, amount) {
  if (!(amount > 0)) return data;
  const levels = Math.max(
    2,
    Math.round((amount / 100) * (MAX_POSTERIZE_LEVELS - 2)) + 2,
  );
  const step = 255 / (levels - 1);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    for (let c = 0; c < 3; c += 1) {
      data[i + c] = Math.round(Math.round(data[i + c] / step) * step);
    }
  }
  return data;
}

/**
 * Sepia: blend each pixel toward the classic photographic sepia matrix by
 * `amount` (0-100). 100 is a full sepia tone; lower values keep the original
 * colour mixed in.
 */
export function applySepia(data, width, height, amount) {
  if (!(amount > 0)) return data;
  const mix = amount / 100;
  const inv = 1 - mix;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    data[i] = inv * r + mix * (0.393 * r + 0.769 * g + 0.189 * b);
    data[i + 1] = inv * g + mix * (0.349 * r + 0.686 * g + 0.168 * b);
    data[i + 2] = inv * b + mix * (0.272 * r + 0.534 * g + 0.131 * b);
  }
  return data;
}

/**
 * Emboss: raise the top-left edge and sink the bottom-right by diffing each
 * pixel against its diagonal neighbour. `amount` (0-100) scales the depth; a
 * 128 mid-grey base keeps flat areas from going fully black.
 */
export function applyEmboss(data, width, height, amount) {
  if (!(amount > 0)) return data;
  const strength = amount * 1.6;
  const src = Uint8ClampedArray.from(data);
  for (let y = 0; y < height; y += 1) {
    const yNext = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const xNext = Math.min(width - 1, x + 1);
      const o = (y * width + x) * 4;
      if (src[o + 3] === 0) continue;
      const diag = (yNext * width + xNext) * 4;
      for (let c = 0; c < 3; c += 1) {
        const lum = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
        const lumDiag =
          0.299 * src[diag] + 0.587 * src[diag + 1] + 0.114 * src[diag + 2];
        data[o + c] = Math.max(
          0,
          Math.min(255, 128 + (lum - lumDiag) * strength),
        );
      }
    }
  }
  return data;
}

/** Deterministic pseudo-random hash for procedural noise/clouds. */
function noise2D(x, y) {
  let n = (Math.floor(x) * 374761393 + Math.floor(y) * 668265263) | 0;
  n = ((n ^ (n >> 13)) * 3266489917) | 0;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x, y) {
  const iX = Math.floor(x);
  const iY = Math.floor(y);
  const fX = x - iX;
  const fY = y - iY;

  // Cubic smoothstep interpolation
  const uX = fX * fX * (3 - 2 * fX);
  const uY = fY * fY * (3 - 2 * fY);

  const n00 = noise2D(iX, iY);
  const n10 = noise2D(iX + 1, iY);
  const n01 = noise2D(iX, iY + 1);
  const n11 = noise2D(iX + 1, iY + 1);

  const nx0 = n00 * (1 - uX) + n10 * uX;
  const nx1 = n01 * (1 - uX) + n11 * uX;

  return nx0 * (1 - uY) + nx1 * uY;
}

function fbmClouds(x, y, octaves = 5) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let totalAmp = 0;
  for (let i = 0; i < octaves; i += 1) {
    val += smoothNoise(x * freq, y * freq) * amp;
    totalAmp += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return val / totalAmp;
}

/**
 * Clouds (Photoshop-style Perlin FBM Fractal noise).
 * Blends fractal atmospheric cloud noise over the layer with configurable amount (0-100).
 */
export function applyClouds(data, width, height, amount, naturalWidth = width) {
  if (!(amount > 0)) return data;
  const mix = amount / 100;
  const invScale = naturalWidth > 0 && width > 0 ? naturalWidth / width : 1;
  const scale = 0.015 * invScale;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      if (data[idx + 3] === 0) continue;
      const cVal = fbmClouds(x * scale, y * scale) * 255;
      data[idx] = Math.round(data[idx] * (1 - mix) + cVal * mix);
      data[idx + 1] = Math.round(data[idx + 1] * (1 - mix) + cVal * mix);
      data[idx + 2] = Math.round(data[idx + 2] * (1 - mix) + cVal * mix);
    }
  }
  return data;
}

/**
 * Solarize: invert pixel luminosity when it exceeds threshold, classic darkroom / Man Ray effect.
 */
export function applySolarize(data, width, height, amount) {
  if (!(amount > 0)) return data;
  const threshold = Math.round(255 * (1 - amount / 100));
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    for (let c = 0; c < 3; c += 1) {
      if (data[i + c] > threshold) {
        data[i + c] = 255 - data[i + c];
      }
    }
  }
  return data;
}

/**
 * Halftone: genuine 45° rotated print-screen halftone in document space.
 * Converts continuous tones into area-proportional anti-aliased dots on a clean
 * paper ground, locked to naturalWidth so zooming never alters dot size.
 */
export function applyHalftone(data, width, height, amount, naturalWidth = width) {
  if (!(amount > 0)) return data;
  if (!Number.isFinite(amount)) return data;
  const amountC = Math.min(amount, 100);
  const scale = naturalWidth > 0 ? width / naturalWidth : 1;
  // amount (1..100) controls screen dot pitch in document pixels (4px..24px).
  const naturalCell = 4 + (amountC / 100) * 20;
  const cell = naturalCell * scale;
  const PAPER = 246;

  // At very low zoom where each screen cell is smaller than 1.5 screen px,
  // use analytical area coverage so brightness stays identical without moiré.
  if (cell < 1.5) {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const cov = Math.max(0, Math.min(1, 1 - lum));
      const inkR = r * 0.72;
      const inkG = g * 0.72;
      const inkB = b * 0.72;
      data[i] = Math.round(PAPER * (1 - cov) + inkR * cov);
      data[i + 1] = Math.round(PAPER * (1 - cov) + inkG * cov);
      data[i + 2] = Math.round(PAPER * (1 - cov) + inkB * cov);
    }
    return data;
  }

  const src = Uint8ClampedArray.from(data);
  const cosA = Math.SQRT1_2; // 45° classic print screen
  const sinA = Math.SQRT1_2;
  const invCell = 1 / cell;
  // Max radius = cell * 0.72 so pure black dots overlap solidly with zero gaps.
  const maxRadius = cell * 0.72;
  const sampleOffset = Math.max(1, Math.round(cell * 0.25));

  // Cache cell averages keyed by integer rotated grid coordinates (cu, cv).
  const cellCache = new Map();
  const sampleCell = (cu, cv) => {
    const key = (cu + 32768) * 65536 + (cv + 32768);
    const cached = cellCache.get(key);
    if (cached) return cached;

    // Center of rotated cell (cu, cv) back in buffer pixel coordinates.
    const uCenter = (cu + 0.5) * cell;
    const vCenter = (cv + 0.5) * cell;
    const cx = uCenter * cosA - vCenter * sinA;
    const cy = uCenter * sinA + vCenter * cosA;

    // 5-point box sample inside the cell (center + 4 corners) for smooth tone.
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    const offsets = [
      [0, 0],
      [-sampleOffset, -sampleOffset],
      [sampleOffset, -sampleOffset],
      [-sampleOffset, sampleOffset],
      [sampleOffset, sampleOffset],
    ];
    for (let k = 0; k < offsets.length; k += 1) {
      const sx = Math.max(0, Math.min(width - 1, Math.round(cx + offsets[k][0])));
      const sy = Math.max(0, Math.min(height - 1, Math.round(cy + offsets[k][1])));
      const o = (sy * width + sx) * 4;
      if (src[o + 3] === 0) continue;
      rSum += src[o];
      gSum += src[o + 1];
      bSum += src[o + 2];
      count += 1;
    }

    const avgR = count > 0 ? rSum / count : PAPER;
    const avgG = count > 0 ? gSum / count : PAPER;
    const avgB = count > 0 ? bSum / count : PAPER;
    const avgLum = (299 * avgR + 587 * avgG + 114 * avgB) / 255000;
    // Area-proportional radius: pi * r^2 ~ (1 - lum) -> r ~ sqrt(1 - lum).
    const radius = maxRadius * Math.sqrt(Math.max(0, 1 - avgLum));
    const entry = {
      radius,
      inkR: avgR * 0.72,
      inkG: avgG * 0.72,
      inkB: avgB * 0.72,
    };
    cellCache.set(key, entry);
    return entry;
  };

  for (let py = 0; py < height; py += 1) {
    const y = py + 0.5;
    for (let px = 0; px < width; px += 1) {
      const o = (py * width + px) * 4;
      if (src[o + 3] === 0) continue;
      const x = px + 0.5;

      // Rotate pixel into 45° halftone screen space.
      const u = x * cosA + y * sinA;
      const v = -x * sinA + y * cosA;
      const cu = Math.floor(u * invCell);
      const cv = Math.floor(v * invCell);
      const du = u - (cu + 0.5) * cell;
      const dv = v - (cv + 0.5) * cell;
      const dist = Math.sqrt(du * du + dv * dv);

      const { radius, inkR, inkG, inkB } = sampleCell(cu, cv);
      const cov = radius > 0 ? Math.max(0, Math.min(1, radius + 0.5 - dist)) : 0;
      if (cov <= 0) {
        data[o] = PAPER;
        data[o + 1] = PAPER;
        data[o + 2] = PAPER;
      } else if (cov >= 1) {
        data[o] = Math.round(inkR);
        data[o + 1] = Math.round(inkG);
        data[o + 2] = Math.round(inkB);
      } else {
        data[o] = Math.round(PAPER * (1 - cov) + inkR * cov);
        data[o + 1] = Math.round(PAPER * (1 - cov) + inkG * cov);
        data[o + 2] = Math.round(PAPER * (1 - cov) + inkB * cov);
      }
    }
  }
  return data;
}
