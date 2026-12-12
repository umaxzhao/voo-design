// Comparison and HTML report rendering for the visual gate.
//
// This module deliberately imports nothing from the browser fixture: the unit
// test in tests/unit/visual-regression-report.test.js can force a failure and
// check the report without launching Playwright or Vite.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compareRasterPixels } from "../tests/e2e/canvas-pixel-comparison.mjs";
import { decodePng, diffImage, encodePng } from "../tests/e2e/ui-screenshot-baseline.mjs";

// The YIQ comparison already ignores per-pixel antialiasing within its 0.2
// threshold. These limits sit on top of it: at most 0.5% of pixels may still
// be structurally different, and windowed SSIM must stay at 0.98. Both are
// intentionally looser than the 0.05% used by the per-platform UI audit so
// cross-platform font rasterisation does not turn every PR red. A real layout
// regression (a moved bar, a resized panel) changes far more than this.
export const MAX_PIXEL_DIFF_RATIO = 0.005;
export const MIN_SSIM = 0.98;

/** Windowed SSIM over luminance; 8x8 windows keep small text regressions visible. */
export function computeSsim(first, second, width, height, windowSize = 8) {
  const luminance = (pixels) => {
    const values = new Float64Array(pixels.length / 4);
    for (let index = 0; index < values.length; index += 1) {
      const offset = index * 4;
      values[index] = pixels[offset] * 0.29889531
        + pixels[offset + 1] * 0.58662247
        + pixels[offset + 2] * 0.11448223;
    }
    return values;
  };
  const a = luminance(first);
  const b = luminance(second);
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  let total = 0;
  let windows = 0;
  for (let top = 0; top < height; top += windowSize) {
    const rows = Math.min(windowSize, height - top);
    for (let left = 0; left < width; left += windowSize) {
      const columns = Math.min(windowSize, width - left);
      const count = rows * columns;
      if (count < 4) continue;
      let sumA = 0;
      let sumB = 0;
      let sumAA = 0;
      let sumBB = 0;
      let sumAB = 0;
      for (let y = top; y < top + rows; y += 1) {
        for (let x = left; x < left + columns; x += 1) {
          const valueA = a[y * width + x];
          const valueB = b[y * width + x];
          sumA += valueA;
          sumB += valueB;
          sumAA += valueA * valueA;
          sumBB += valueB * valueB;
          sumAB += valueA * valueB;
        }
      }
      const meanA = sumA / count;
      const meanB = sumB / count;
      const varianceA = sumAA / count - meanA * meanA;
      const varianceB = sumBB / count - meanB * meanB;
      const covariance = sumAB / count - meanA * meanB;
      total += ((2 * meanA * meanB + c1) * (2 * covariance + c2))
        / ((meanA * meanA + meanB * meanB + c1) * (varianceA + varianceB + c2));
      windows += 1;
    }
  }
  return windows ? total / windows : 1;
}

/**
 * Compare two PNG buffers. The returned entry keeps the images (as buffers)
 * only for a failure, which is exactly what the HTML report needs.
 */
export function compareScreenshots({ name, baseline, actual }) {
  const expected = decodePng(baseline);
  const observed = decodePng(actual);
  if (expected.width !== observed.width || expected.height !== observed.height) {
    return {
      name,
      status: "changed",
      reason: `size ${expected.width}x${expected.height} -> ${observed.width}x${observed.height}`,
      images: { baseline, actual, diff: null },
    };
  }
  const yiq = compareRasterPixels(expected.pixels, observed.pixels, expected.width);
  const ratio = yiq.unmatchedPixels / (expected.width * expected.height);
  const ssim = computeSsim(expected.pixels, observed.pixels, expected.width, expected.height);
  const passed = ratio <= MAX_PIXEL_DIFF_RATIO && ssim >= MIN_SSIM;
  return {
    name,
    status: passed ? "passed" : "changed",
    ratio,
    ssim,
    images: passed ? null : { baseline, actual, diff: encodePng(diffImage(expected, observed)) },
  };
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));
}

const dataUrl = (png) => `data:image/png;base64,${png.toString("base64")}`;

function figure(label, png) {
  if (!png) return `<figure><div class="missing">${label} unavailable</div><figcaption>${label}</figcaption></figure>`;
  return `<figure><img src="${dataUrl(png)}" alt="${label}"><figcaption>${label}</figcaption></figure>`;
}

function metrics(entry) {
  if (entry.ratio === undefined) return `<p class="reason">${escapeHtml(entry.reason ?? "no metrics")}</p>`;
  const pixel = (entry.ratio * 100).toFixed(3);
  const ssim = entry.ssim.toFixed(4);
  return `<dl class="metrics">
      <div><dt>Pixel difference</dt><dd>${pixel}% <span>(limit ${(MAX_PIXEL_DIFF_RATIO * 100).toFixed(3)}%)</span></dd></div>
      <div><dt>SSIM</dt><dd>${ssim} <span>(minimum ${MIN_SSIM.toFixed(2)})</span></dd></div>
    </dl>`;
}

/** Render one self-contained HTML page; images are embedded, no assets needed. */
export function renderVisualReport(results) {
  const failures = results.filter((result) => result.status === "changed" || result.status === "missing");
  if (!failures.length) return "";
  const sections = failures.map((entry) => {
    const images = entry.images ?? {};
    return `<section class="failure" data-shot="${escapeHtml(entry.name)}">
      <h2>${escapeHtml(entry.name)} <span class="badge">${escapeHtml(entry.status)}</span></h2>
      ${metrics(entry)}
      <div class="figures">
        ${figure("Baseline", images.baseline)}
        ${figure("Actual", images.actual)}
        ${figure("Diff", images.diff)}
      </div>
    </section>`;
  }).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Visual regression report</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; background: #0b0b0b; color: #e5e5e5; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
    header { margin-bottom: 24px; }
    h1 { margin: 0 0 6px; font-size: 18px; font-weight: 600; }
    p.summary { margin: 0; color: #a3a3a3; }
    section.failure { margin: 0 0 24px; padding: 16px; border: 1px solid #2a2a2a; border-radius: 12px; background: #121212; }
    h2 { margin: 0 0 10px; font-size: 14px; font-weight: 600; }
    .badge { margin-left: 6px; padding: 1px 7px; border-radius: 999px; background: #4c1d24; color: #fecdd3; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; }
    dl.metrics { display: flex; flex-wrap: wrap; gap: 8px 28px; margin: 0 0 14px; }
    dl.metrics div { display: flex; gap: 8px; }
    dt { color: #a3a3a3; }
    dd { margin: 0; color: #f5f5f5; }
    dd span { color: #737373; }
    p.reason { margin: 0 0 14px; color: #fca5a5; }
    .figures { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
    figure { margin: 0; min-width: 0; max-width: 100%; }
    figure img { display: block; max-width: 100%; border: 1px solid #2a2a2a; border-radius: 6px; background: #000; }
    figcaption { margin-top: 4px; color: #a3a3a3; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; }
    .missing { display: grid; place-items: center; min-width: 180px; min-height: 80px; border: 1px dashed #3a3a3a; border-radius: 6px; color: #737373; font-size: 11px; }
  </style>
</head>
<body>
  <header>
    <h1>Visual regression report</h1>
    <p class="summary">${failures.length} of ${results.length} screenshot(s) failed · pixel limit ${(MAX_PIXEL_DIFF_RATIO * 100).toFixed(3)}% · SSIM minimum ${MIN_SSIM.toFixed(2)}</p>
  </header>
  ${sections}
</body>
</html>
`;
}

/**
 * Write visual-report/index.html and return its path, or null when every
 * screenshot passed (an empty report is not worth an artifact).
 */
export async function writeVisualReport(results, { reportDir } = {}) {
  const html = renderVisualReport(results);
  if (!html) return null;
  const directory = reportDir ?? join(process.cwd(), "visual-report");
  await mkdir(directory, { recursive: true });
  const path = join(directory, "index.html");
  await writeFile(path, html);
  return path;
}
