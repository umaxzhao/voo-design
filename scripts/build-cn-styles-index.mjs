#!/usr/bin/env node
/**
 * Builds the index entries for the cn-* community styles from their DESIGN.md
 * frontmatter, and writes src/canvas/cn_styles_index.js.
 *
 * Each style gets the same shape the Stringers brand index uses: id, name, a
 * short tagline, fits, mode, palette, font, and the spec URL. Reference images
 * come from brand_reference_sets.js, so the thumbnail and full set stay in
 * one place. Run after scripts/generate-cn-style-refs.py.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DESIGN_DIR = resolve(ROOT, "public/community/design-md");
const OUT = resolve(ROOT, "src/canvas/cn_styles_index.js");

function frontmatter(md) {
  const match = md.match(/^---\n([\s\S]*?)\n---/);
  return match ? match[1] : "";
}

function field(fm, key) {
  const match = fm.match(new RegExp(`^${key}:\\s*"?(.*?)"?$`, "m"));
  return match ? match[1].trim() : "";
}

function colors(fm) {
  const out = {};
  const block = fm.match(/^colors:\n((?:  .*\n?)*)/m);
  if (!block) return out;
  for (const line of block[1].split("\n")) {
    const m = line.match(/^\s+([\w-]+):\s*"(#[0-9A-Fa-f]{6})"/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** `radius: { chip: 999, card: 20, button: 999 }` from the spec. */
function radius(fm) {
  const block = fm.match(/^radius:\s*\{([^}]*)\}/m);
  if (!block) return null;
  const out = {};
  for (const match of block[1].matchAll(/([\w-]+):\s*(\d+)/g)) out[match[1]] = Number(match[2]);
  return Object.keys(out).length ? out : null;
}

/** `type: { body: "PingFang SC · 15pt · 400" }` -> px per role (1pt = 4/3 px). */
function typeScale(fm) {
  const block = fm.match(/^type:\n((?:  .*\n?)*)/m);
  if (!block) return null;
  const out = {};
  for (const line of block[1].split("\n")) {
    const match = line.match(/^\s+([\w-]+):\s*"([^"]+)"/);
    const pt = Number(match?.[2].match(/([\d.]+)pt/)?.[1]);
    if (match && Number.isFinite(pt)) out[match[1]] = Math.round((pt * 4) / 3);
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Map a style's own colour names onto the standard roles designSystemColors()
 * reads (paper, white, soft, ink, secondary, brand, line). Without this every
 * role is undefined, and the generated prompt says "undefined". The mapping
 * follows the spec's colour token table, so the spec stays the only source.
 */
const ROLE_MAP = {
  canvas: "paper",
  surface: "white",
  raised: "soft",
  ink: "ink",
  "ink-2": "secondary",
  hairline: "line",
};

/** Relative luminance of a hex colour (WCAG). */
function relativeLuminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Button text: whichever of white or black reads better on the accent. */
function readableInk(hex) {
  const l = relativeLuminance(hex);
  const withWhite = 1.05 / (l + 0.05);
  const withBlack = (l + 0.05) / 0.05;
  return withWhite >= withBlack ? "#FFFFFF" : "#000000";
}

function roleColors(own) {
  const out = {};
  for (const [name, hex] of Object.entries(own)) {
    if (ROLE_MAP[name]) out[ROLE_MAP[name]] = hex;
  }
  // The first accent colour that is not a neutral role is the primary action.
  const accent = Object.entries(own).find(([name]) => !ROLE_MAP[name])?.[1];
  out.brand = out.brand ?? accent ?? own.ink ?? "#000000";
  out.brandHover = out.brand;
  out.brandInk = readableInk(out.brand);
  out.paper = out.paper ?? own.canvas ?? "#FFFFFF";
  out.white = out.white ?? own.surface ?? "#FFFFFF";
  out.soft = out.soft ?? own.raised ?? out.paper;
  out.ink = out.ink ?? own.ink ?? "#000000";
  out.secondary = out.secondary ?? own["ink-2"] ?? out.ink;
  // Prefer the explicit hairline from the spec; never borrow the secondary text colour.
  out.line = own.hairline ?? out.line ?? out.soft;
  return out;
}

/** First prose line of a `## ...` section, e.g. the use-case list in `## 适用场景`. */
function sectionLine(md, title) {
  const block = md.match(new RegExp(`^## ${title}\\n([\\s\\S]*?)(?=^## |\\z)`, "m"));
  if (!block) return "";
  const line = block[1].split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("-") && !l.startsWith("|"));
  return (line ?? "").replace(/[。.]$/, "").trim();
}

function fontLine(md) {
  const match = md.match(/^- 字体[^\n]*|^\s*display:\s*"([^"]+)"/m);
  return match ? (match[1] ?? "PingFang SC") : "PingFang SC";
}

/** Relative luminance of a hex colour, so a dark canvas is detected whatever its first digit is. */
function isDarkColor(hex) {
  if (typeof hex !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(hex)) return false;
  return relativeLuminance(hex) < 0.25;
}

/**
 * The gallery filters on the six Stringers aesthetic families. Each cn style
 * joins the family that matches its look so the existing chips find it;
 * cn-lifestyle stays available as the Chinese-internet family keyword.
 */
const AESTHETIC_FAMILY = {
  "cn-520-confession": "playful-illustrated",
  "cn-618-party": "bold-graphic",
  "cn-anniversary-memory": "editorial-print",
  "cn-blind-box": "playful-illustrated",
  "cn-checkin-challenge": "playful-illustrated",
  "cn-double11-rush": "bold-graphic",
  "cn-dragon-boat": "retro-tactile",
  "cn-esports": "dark-instrument",
  "cn-fitness-habit": "dark-instrument",
  "cn-flash-sale": "bold-graphic",
  "cn-food-delivery": "playful-illustrated",
  "cn-live-commerce": "dark-instrument",
  "cn-mayday-travel": "editorial-print",
  "cn-membership": "minimal-modern",
  "cn-mid-autumn": "editorial-print",
  "cn-music-festival": "bold-graphic",
  "cn-pet-care": "playful-illustrated",
  "cn-ride-hailing": "minimal-modern",
  "cn-school-season": "playful-illustrated",
  "cn-spring-red-packet": "retro-tactile",
  "cn-study-focus": "minimal-modern",
  "cn-wallet-payment": "minimal-modern",
};

const dirs = readdirSync(DESIGN_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name.startsWith("cn-"))
  .map((d) => d.name)
  .sort();

const entries = [];
for (const slug of dirs) {
  const md = readFileSync(resolve(DESIGN_DIR, slug, "DESIGN.md"), "utf8");
  const fm = frontmatter(md);
  const description = field(fm, "description");
  const headingMatch = md.match(/^# (.+?) · 设计规范/m);
  const nameZh = headingMatch ? headingMatch[1] : slug;
  // The style's display name is the part before the first full stop of the
  // description, e.g. "双十一大促 · 活动营销" -> "双十一大促".
  const shortZh = (description.split("。")[0] ?? nameZh).split(" · ")[0].trim();
  const tagline = (description.split("。")[0] ?? description).trim();
  // The brief repeats both fields, so `fits` must be the spec's own use-case
  // list, not the tagline again.
  const fits = sectionLine(md, "适用场景") || tagline;
  const mode = /深色|dark/i.test(description) || isDarkColor(colors(fm).canvas) ? "dark" : "light";
  entries.push({
    id: `cn-${slug.replace(/^cn-/, "")}`,
    slug,
    name: shortZh,
    nameZh: shortZh,
    tagline,
    taglineZh: tagline,
    fits,
    mode,
    appTypes: [AESTHETIC_FAMILY[slug] ?? "cn-lifestyle"],
    ...(radius(fm) ? { radius: radius(fm) } : {}),
    ...(typeScale(fm) ? { typeScale: typeScale(fm) } : {}),
    coverImage: existsSync(resolve(ROOT, "public/community/brand-references/thumbs", `${slug}.png`))
      ? `community/brand-references/thumbs/${slug}.png`
      : `community/brand-references/${slug}-cn-mobile.avif`,
    // Gallery cards use a 640-wide variant when it exists; previews and the
    // DESIGN.md references keep the full-size image.
    ...(existsSync(resolve(ROOT, "public/community/brand-references/previews", `${slug}-cn-mobile-640.avif`))
      ? { cardPreview: `community/brand-references/previews/${slug}-cn-mobile-640.avif` }
      : {}),
    cardUrl: `community/design-md/${slug}/DESIGN.md`,
    designMdUrl: `community/design-md/${slug}/DESIGN.md`,
    sourceName: "VOO 原创",
    sourceUrl: `community/design-md/${slug}/DESIGN.md`,
    colors: roleColors(colors(fm)),
    font: fontLine(md),
  });
}

const output = `/**
 * Generated by scripts/build-cn-styles-index.mjs from public/community/design-md/cn-*.
 * Original VOO styles for Chinese products. Do not edit by hand.
 */
export const CN_STYLES = Object.freeze(${JSON.stringify(entries, null, 2)});
`;
writeFileSync(OUT, output, "utf8");
console.log(`wrote ${entries.length} cn-* styles to ${OUT}`);
