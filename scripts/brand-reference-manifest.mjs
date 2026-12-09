#!/usr/bin/env node
/**
 * Scans public/community/brand-references and writes the reference sets the
 * community gallery renders: one desktop screen, one three-phone screen, and a
 * component kit when a brand has one drawn in VOO.
 *
 * The gallery cannot check the filesystem at runtime, so this generated module
 * is the single source of truth for which brands have which pictures.
 *
 * Usage: node scripts/brand-reference-manifest.mjs
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REFERENCE_DIR = resolve(ROOT, "public/community/brand-references");
const KIT_DIR = resolve(ROOT, "public/community/brands");
const OUT = resolve(ROOT, "src/canvas/brand_reference_sets.js");
const THUMB_DIR = resolve(REFERENCE_DIR, "thumbs");
const WEBP_DIR = resolve(THUMB_DIR, "webp");
/** Card thumbnails stay small: 300 covers at full size would be hundreds of MB. */
const THUMB_W = 480;
const THUMB_H = 270;
/** Responsive WebP candidates for the card; 640w is the 2x slot of a 320px card. */
const WEBP_WIDTHS = [320, 480, 640];
const COVER_SIZES = "(min-width: 768px) 320px, 45vw";
const hasFfmpeg = () =>
  spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

/**
 * One WebP candidate per width, encoded once and reused. The 480 PNG thumb is
 * already the card's reference size, so only the 2x candidate decodes the
 * original screenshot.
 */
function writeWebp(slug, sourceFile, width, ffmpeg) {
  const target = resolve(WEBP_DIR, `${slug}-${width}.webp`);
  if (existsSync(target)) return target;
  if (!ffmpeg) return null;
  const source = width > THUMB_W
    ? resolve(ROOT, "public", sourceFile)
    : resolve(THUMB_DIR, `${slug}.png`);
  if (!existsSync(source)) return null;
  const height = Math.round((width * THUMB_H) / THUMB_W);
  const result = spawnSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y", "-i", source,
    "-vf", `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`,
    "-frames:v", "1", "-c:v", "libwebp", "-quality", "78", "-compression_level", "6",
    target,
  ], { stdio: "inherit" });
  return result.status === 0 && existsSync(target) ? target : null;
}

/** Box-filter downscale, so text in a cover still reads at card size. */
function writeThumb(file, slug) {
  const target = resolve(THUMB_DIR, `${slug}.png`);
  if (existsSync(target)) return;
  const source = PNG.sync.read(readFileSync(resolve(REFERENCE_DIR, file)));
  const out = new PNG({ width: THUMB_W, height: THUMB_H });
  const stepX = source.width / THUMB_W;
  const stepY = source.height / THUMB_H;
  for (let y = 0; y < THUMB_H; y += 1) {
    const y0 = Math.floor(y * stepY);
    const y1 = Math.min(source.height, Math.max(y0 + 1, Math.floor((y + 1) * stepY)));
    for (let x = 0; x < THUMB_W; x += 1) {
      const x0 = Math.floor(x * stepX);
      const x1 = Math.min(source.width, Math.max(x0 + 1, Math.floor((x + 1) * stepX)));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          const i = (source.width * sy + sx) << 2;
          r += source.data[i];
          g += source.data[i + 1];
          b += source.data[i + 2];
          n += 1;
        }
      }
      const to = (THUMB_W * y + x) << 2;
      out.data[to] = r / n;
      out.data[to + 1] = g / n;
      out.data[to + 2] = b / n;
      out.data[to + 3] = 255;
    }
  }
  writeFileSync(target, PNG.sync.write(out));
}

const ffmpegAvailable = hasFfmpeg();
if (!ffmpegAvailable) console.warn("ffmpeg not found: writing the PNG cover only");

const entries = new Map();
for (const name of readdirSync(REFERENCE_DIR)) {
  const match = /^(.+)-(desktop|mobile)\.png$/.exec(name);
  if (!match) continue;
  const [, slug, kind] = match;
  const entry = entries.get(slug) ?? {};
  entry[kind] = `community/brand-references/${name}`;
  entries.set(slug, entry);
}

const sets = {};
for (const [slug, entry] of [...entries].sort(([a], [b]) => a.localeCompare(b))) {
  const previews = [];
  if (entry.desktop) previews.push({ label: "Desktop", src: entry.desktop });
  if (entry.mobile) previews.push({ label: "Phones", src: entry.mobile });
  const kit = resolve(KIT_DIR, slug, "kit.png");
  if (existsSync(kit)) previews.push({ label: "Kit", src: `community/brands/${slug}/kit.png` });
  if (previews.length === 0) continue;
  mkdirSync(THUMB_DIR, { recursive: true });
  // Web and mobile screens both make usable card covers; a mobile-only
  // brand must not fall back to the full-size screenshot.
  const coverSource = entry.desktop ?? entry.mobile;
  if (coverSource) writeThumb(coverSource, slug);
  const thumb = existsSync(resolve(THUMB_DIR, `${slug}.png`))
    ? `community/brand-references/thumbs/${slug}.png`
    : previews[0].src;
  let coverImageSrcSet;
  if (coverSource && existsSync(resolve(THUMB_DIR, `${slug}.png`))) {
    mkdirSync(WEBP_DIR, { recursive: true });
    const candidates = WEBP_WIDTHS
      .map((width) => ({ width, file: writeWebp(slug, coverSource, width, ffmpegAvailable) }))
      .filter((candidate) => candidate.file);
    if (candidates.length > 1) {
      coverImageSrcSet = candidates
        .map(({ width }) => `community/brand-references/thumbs/webp/${slug}-${width}.webp ${width}w`)
        .join(", ");
    }
  }
  sets[slug] = {
    coverImage: thumb,
    ...(coverImageSrcSet
      ? { coverImageSrcSet, coverImageSizes: COVER_SIZES }
      : {}),
    previews,
  };
}

const output = `/**
 * Generated by scripts/brand-reference-manifest.mjs — do not edit by hand.
 *
 * Which community brand has which reference pictures. \`coverImage\` is the card
 * thumbnail; \`previews\` is the full set shown in the style dialog.
 */
export const BRAND_REFERENCE_SETS = Object.freeze(${JSON.stringify(sets, null, 2)});
`;

writeFileSync(OUT, output, "utf8");
console.log(`wrote ${Object.keys(sets).length} reference sets to ${OUT}`);
