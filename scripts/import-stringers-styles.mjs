#!/usr/bin/env node
/**
 * Converts Stringers' `catalog.json` (https://stringers.io/styles/catalog.json)
 * into a lightweight ES module index (`src/canvas/stringers_styles_index.js`).
 *
 * Cover images and full `cards/<slug>.md` documents remain remote and are
 * loaded on demand so the app bundle stays small.
 *
 * Usage:
 *   node scripts/import-stringers-styles.mjs
 *   node scripts/import-stringers-styles.mjs /path/to/catalog.json
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { specRadius, specTypeScale } from "./lib/spec_tokens.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_FILE = resolve(ROOT, "src/canvas/stringers_styles_index.js");
const BASE_URL = "https://stringers.io/styles/";

function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = trimmed.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
  if (!match) return null;
  const raw = match[1];
  if (raw.length === 3) {
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toUpperCase();
  }
  return `#${raw.slice(0, 6)}`.toUpperCase();
}

function hexToRgb(hex) {
  const clean = normalizeHex(hex);
  if (!clean) return [128, 128, 128];
  const n = parseInt(clean.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function mixHex(a, b, ratio) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * ratio, g1 + (g2 - g1) * ratio, b1 + (b2 - b1) * ratio);
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function saturation(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/** Extract hex values from frontmatter / YAML color section of design_md. */
function parseDesignMdColors(md = "", mode = "light") {
  const map = {};
  if (typeof md !== "string" || !md) return map;
  // Prefer the matching light/dark block when present; fall back to flat key: "#HEX".
  const lines = md.split(/\r?\n/);
  let inFrontmatter = false;
  let inColors = false;
  let activeSubMode = null;
  for (const line of lines) {
    if (line.trim() === "---") {
      if (!inFrontmatter) {
        inFrontmatter = true;
        continue;
      }
      break;
    }
    if (!inFrontmatter) continue;
    if (/^colors:\s*$/.test(line)) {
      inColors = true;
      continue;
    }
    if (inColors && /^\S/.test(line)) {
      inColors = false;
      activeSubMode = null;
      continue;
    }
    if (!inColors) continue;
    const subMatch = line.match(/^  (light|dark):\s*$/);
    if (subMatch) {
      activeSubMode = subMatch[1];
      continue;
    }
    const kv = line.match(/^\s+([a-zA-Z0-9_-]+):\s*["']?(#[0-9a-fA-F]{3,8})["']?/);
    if (kv) {
      const hex = normalizeHex(kv[2]);
      if (!hex) continue;
      if (!activeSubMode || activeSubMode === mode) {
        map[kv[1].toLowerCase()] = hex;
      } else if (!(kv[1].toLowerCase() in map)) {
        map[kv[1].toLowerCase()] = hex;
      }
    }
  }
  return map;
}

function parseDesignMdFont(md = "") {
  if (typeof md !== "string" || !md) return "Inter";
  const match = md.match(/fontFamily:\s*["']?([^"'\n,]+)["']?/i) ||
    md.match(/heading:\s*["']?([^"'\n,]+)["']?/i) ||
    md.match(/display:\s*["']?([^"'\n,]+)["']?/i);
  const raw = match?.[1]?.trim();
  if (!raw || raw.length > 40) return "Inter";
  return raw;
}

function pickFirst(map, keys) {
  for (const key of keys) {
    if (map[key]) return map[key];
  }
  return null;
}

function derivePalette(style) {
  const mode = style.mode === "dark" ? "dark" : "light";
  const mdColors = parseDesignMdColors(style.design_md, mode);
  const swatches = (Array.isArray(style.swatches) ? style.swatches : [])
    .map(normalizeHex)
    .filter(Boolean);
  const bgHex = normalizeHex(style.bg_hex);

  const paper =
    pickFirst(mdColors, ["canvas", "background", "bg", "paper", "surface-dim", "surface"]) ||
    bgHex ||
    swatches[0] ||
    (mode === "dark" ? "#111113" : "#F7F7F5");

  const isDark = luminance(paper) < 0.25 || mode === "dark";

  const white =
    pickFirst(mdColors, ["surface", "card", "panel", "surface-container", "elevated"]) ||
    (isDark ? mixHex(paper, "#FFFFFF", 0.07) : mixHex(paper, "#FFFFFF", 0.72));

  const soft =
    pickFirst(mdColors, ["well", "surface-container-low", "surface-variant", "muted", "soft", "chip"]) ||
    (isDark ? mixHex(paper, "#FFFFFF", 0.13) : mixHex(paper, "#000000", 0.06));

  let ink =
    pickFirst(mdColors, ["ink", "on-surface", "on-background", "text", "fg", "foreground"]) ||
    (isDark ? "#F5F5F7" : "#111113");
  if (contrastRatio(paper, ink) < 4.5) {
    ink = isDark ? "#F5F5F7" : "#111113";
  }

  let secondary =
    pickFirst(mdColors, ["ink-2", "on-surface-variant", "text-muted", "muted-ink", "secondary-text"]) ||
    mixHex(ink, paper, 0.36);
  if (contrastRatio(paper, secondary) < 3) {
    secondary = mixHex(ink, paper, 0.28);
  }

  // Pick a vivid accent swatch when mdColors does not specify tint/accent/primary.
  const accentFromSwatches =
    swatches
      .filter((hex) => hex !== paper && hex !== white && contrastRatio(paper, hex) >= 1.8)
      .sort((a, b) => saturation(b) - saturation(a))[0] || null;

  const brand =
    pickFirst(mdColors, ["tint", "accent", "primary", "brand", "cta", "highlight"]) ||
    accentFromSwatches ||
    (isDark ? "#E5E5E5" : "#18181B");

  const brandHover = mixHex(brand, isDark ? "#FFFFFF" : "#000000", 0.14);
  const brandInk = luminance(brand) > 0.42 ? "#111113" : "#FFFFFF";

  const line =
    pickFirst(mdColors, ["hairline", "outline-variant", "outline", "border", "line", "divider"]) ||
    mixHex(paper, ink, isDark ? 0.18 : 0.14);

  return { paper, white, soft, ink, secondary, brand, brandHover, brandInk, line };
}

async function loadCatalog() {
  const inputPath = process.argv[2];
  if (inputPath) {
    return JSON.parse(readFileSync(resolve(inputPath), "utf8"));
  }
  const res = await fetch(`${BASE_URL}catalog.json`);
  if (!res.ok) throw new Error(`Failed to fetch catalog.json (${res.status})`);
  return await res.json();
}

const catalog = await loadCatalog();
const appTypes = (catalog.app_types ?? []).map(({ slug, zh, en }) => ({ slug, zh, en }));
const seen = new Set();
const styles = [];

for (const raw of catalog.styles ?? []) {
  const id = String(raw.slug ?? "").trim();
  if (!id || seen.has(id)) continue;
  seen.add(id);
  const font = parseDesignMdFont(raw.design_md);
  styles.push({
    id,
    name: String(raw.name || id).trim(),
    tagline: String(raw.tagline || "").trim(),
    taglineZh: String(raw.tagline_zh || raw.tagline || "").trim(),
    fits: String(raw.fits || "").trim(),
    mode: raw.mode === "dark" ? "dark" : "light",
    appTypes: Array.isArray(raw.app_types) ? raw.app_types.filter((t) => typeof t === "string") : [],
    coverImage: raw.shots?.home ? `${BASE_URL}${raw.shots.home}` : null,
    cardUrl: raw.card_url ? `${BASE_URL}${raw.card_url}` : null,
    sourceUrl: `${BASE_URL}?s=${encodeURIComponent(id)}`,
    colors: derivePalette(raw),
    font,
    ...(specRadius(raw.design_md ?? "") ? { radius: specRadius(raw.design_md) } : {}),
    ...(specTypeScale(raw.design_md ?? "") ? { typeScale: specTypeScale(raw.design_md) } : {}),
  });
}

const output = `/**
 * Lightweight index of Stringers UI design styles (${styles.length} styles).
 * Generated from ${BASE_URL}catalog.json via scripts/import-stringers-styles.mjs.
 * Cover thumbnails and full cards/<slug>.md documents load lazily on demand.
 */

export const STRINGERS_BASE_URL = ${JSON.stringify(BASE_URL)};

export const STRINGERS_APP_TYPES = Object.freeze(${JSON.stringify(appTypes, null, 2)});

export const STRINGERS_STYLES = Object.freeze(${JSON.stringify(styles)});
`;

writeFileSync(OUT_FILE, output, "utf8");
console.log(`Wrote ${styles.length} styles (${(Buffer.byteLength(output) / 1024).toFixed(1)} KB) to ${OUT_FILE}`);
