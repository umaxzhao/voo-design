#!/usr/bin/env node
/**
 * Fetches the MIT-licensed Community styles from `xintu1314/screenbench`
 * and emits a lightweight index (`src/canvas/screenbench_styles_index.js`).
 *
 * Only MIT-licensed open-source styles in the public repo are imported;
 * commercial Pro assets are never fetched.
 */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_FILE = resolve(ROOT, "src/canvas/screenbench_styles_index.js");
const REPO = "xintu1314/screenbench";
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}/main`;

function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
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

function parseTokensCss(css = "") {
  const vars = {};
  for (const match of css.matchAll(/--([a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g)) {
    const key = match[1].toLowerCase();
    const val = match[2].trim();
    if (!(key in vars)) vars[key] = val;
  }
  return vars;
}

function mapAppTypes(slug, meta, isDark) {
  const cat = String(meta.category || "");
  const text = `${slug} ${meta.en || ""} ${meta.scene || ""} ${meta.summary || ""}`.toLowerCase();
  if (slug.startsWith("watch-") || isDark || /终端|仪表|暗|watch|fintech|volt/.test(text)) {
    return ["dark-instrument"];
  }
  if (/纸|杂志|编辑|editorial|paper|receipt|typography|印刷/.test(text)) {
    return ["editorial-print"];
  }
  if (/涂鸦|插画|游戏|玩|doodle|gamify|sunny|pastel|cute/.test(text)) {
    return ["playful-illustrated"];
  }
  if (/拟物|复古|胶片|光学|陶瓷|neumorph|optics|porcelain|matcha|retro/.test(text)) {
    return ["retro-tactile"];
  }
  if (/撞色|荧光|高饱和|lime|citrus|bold|neon/.test(text)) {
    return ["bold-graphic"];
  }
  if (/材质|极简|现代|saas|studio|bento|calm|pureai|crystal|aurora/.test(`${cat} ${text}`)) {
    return ["minimal-modern"];
  }
  return ["minimal-modern"];
}

function derivePalette(meta, vars) {
  const swatches = (Array.isArray(meta.swatch) ? meta.swatch : []).map(normalizeHex).filter(Boolean);
  const paper = normalizeHex(vars.bg) || swatches[0] || "#F7F7F5";
  const isDark = luminance(paper) < 0.25;

  const white =
    normalizeHex(vars.surface) ||
    normalizeHex(vars["surface-1"]) ||
    (isDark ? mixHex(paper, "#FFFFFF", 0.08) : mixHex(paper, "#FFFFFF", 0.72));

  const soft =
    normalizeHex(vars["surface-2"]) ||
    normalizeHex(vars.well) ||
    (isDark ? mixHex(paper, "#FFFFFF", 0.14) : mixHex(paper, "#000000", 0.06));

  let ink = normalizeHex(vars.ink) || (isDark ? "#F5F5F7" : "#111113");
  if (contrastRatio(paper, ink) < 4.5) {
    ink = isDark ? "#F5F5F7" : "#111113";
  }

  let secondary = normalizeHex(vars["ink-2"]) || normalizeHex(vars.muted) || mixHex(ink, paper, 0.36);
  if (contrastRatio(paper, secondary) < 3) {
    secondary = mixHex(ink, paper, 0.28);
  }

  const brand =
    normalizeHex(vars["accent-text"]) ||
    normalizeHex(vars.accent) ||
    swatches[1] ||
    swatches[0] ||
    (isDark ? "#E5E5E5" : "#18181B");

  const brandHover = mixHex(brand, isDark ? "#FFFFFF" : "#000000", 0.14);
  const brandInk = normalizeHex(vars["accent-ink"]) || (luminance(brand) > 0.42 ? "#111113" : "#FFFFFF");
  const line = normalizeHex(vars.line) || mixHex(paper, ink, isDark ? 0.18 : 0.14);

  return {
    isDark,
    colors: { paper, white, soft, ink, secondary, brand, brandHover, brandInk, line },
  };
}

const treeRes = await fetch(`https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`);
if (!treeRes.ok) throw new Error(`GitHub tree API failed (${treeRes.status})`);
const treeData = await treeRes.json();
const paths = new Set((treeData.tree ?? []).map((entry) => entry.path));

const slugs = [...paths]
  .filter((p) => /^styles\/[^/]+\/meta\.json$/.test(p))
  .map((p) => p.split("/")[1])
  .sort();

const styles = [];
for (const slug of slugs) {
  const [metaRes, tokensRes] = await Promise.all([
    fetch(`${RAW_BASE}/styles/${slug}/meta.json`),
    fetch(`${RAW_BASE}/styles/${slug}/tokens.css`),
  ]);
  if (!metaRes.ok) continue;
  const meta = await metaRes.json();
  const tokensCss = tokensRes.ok ? await tokensRes.text() : "";
  const vars = parseTokensCss(tokensCss);
  const { isDark, colors } = derivePalette(meta, vars);
  const previewPath = `previews-free/${slug}.webp`;
  const hasPreview = paths.has(previewPath);
  const hasGuide = paths.has(`styles/${slug}/guide.md`);
  const fontRaw = (vars["font-heading"] || vars.font || "Inter").split(",")[0].replace(/['"]/g, "").trim();

  styles.push({
    id: `sb-${slug}`,
    slug,
    name: String(meta.en || meta.name || slug).trim(),
    nameZh: String(meta.name || meta.en || slug).trim(),
    tagline: String(meta.summary || meta.scene || "").trim(),
    taglineZh: String(meta.scene ? `${meta.scene} · ${meta.summary || ""}` : meta.summary || "").trim(),
    fits: String(meta.scene || "").trim(),
    mode: isDark ? "dark" : "light",
    appTypes: mapAppTypes(slug, meta, isDark),
    coverImage: hasPreview ? `${RAW_BASE}/${previewPath}` : null,
    cardUrl: hasGuide ? `${RAW_BASE}/styles/${slug}/guide.md` : null,
    sourceName: "ScreenBench",
    sourceUrl: `https://screenbench.dev/studio/#${encodeURIComponent(slug)}`,
    order: Number.isFinite(meta.order) ? meta.order : 999,
    colors,
    font: fontRaw && fontRaw.length <= 40 ? fontRaw : "Inter",
  });
}

styles.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
const cleaned = styles.map(({ order: _order, slug: _slug, ...rest }) => rest);

const output = `/**
 * Lightweight index of ScreenBench MIT Community UI design systems (${cleaned.length} styles).
 * Generated from https://github.com/${REPO} (MIT License) via scripts/import-screenbench-styles.mjs.
 * Previews and full styles/<slug>/guide.md documents load lazily on demand.
 */

export const SCREENBENCH_STYLES = Object.freeze(${JSON.stringify(cleaned)});
`;

writeFileSync(OUT_FILE, output, "utf8");
console.log(`Wrote ${cleaned.length} ScreenBench MIT styles (${(Buffer.byteLength(output) / 1024).toFixed(1)} KB) to ${OUT_FILE}`);
