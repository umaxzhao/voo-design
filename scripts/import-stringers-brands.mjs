#!/usr/bin/env node
/**
 * Converts the Stringers brand design catalog (the `design-md/` folder of
 * https://github.com/komako-workshop/stringers) into a lightweight ES module
 * index (`src/canvas/stringers_brands_index.js`).
 *
 * Each entry keeps the DESIGN.md link, the reference/preview link and a small
 * palette derived from the document. Full DESIGN.md files stay remote and are
 * loaded on demand, exactly like the Stringers `cards/<slug>.md` documents.
 *
 * Usage:
 *   node scripts/import-stringers-brands.mjs /path/to/stringers/design-md
 *   node scripts/import-stringers-brands.mjs /path/to/stringers/design-md/README.md
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_FILE = resolve(ROOT, "src/canvas/stringers_brands_index.js");
/** DESIGN.md files are served from our own origin, not from GitHub. */
const DOCS_DIR = resolve(ROOT, "public/community/design-md");
const DOCS_BASE = "community/design-md/";
const REFERENCE_DIR = resolve(ROOT, "public/community/brand-references");
const REFERENCE_BASE = "community/brand-references/";
const REFERENCE_EXTENSIONS = ["webp", "png", "jpg", "jpeg"];

const CATEGORIES = [
  { heading: "Hardware & Tech", slug: "brand-hardware-tech", zh: "科技硬件", en: "Hardware & Tech" },
  { heading: "Dev & AI", slug: "brand-dev-ai", zh: "开发与 AI", en: "Dev & AI" },
  { heading: "Productivity", slug: "brand-productivity", zh: "效率工具", en: "Productivity" },
  { heading: "Lifestyle & Commerce", slug: "brand-lifestyle-commerce", zh: "生活消费", en: "Lifestyle & Commerce" },
  { heading: "Media & Entertainment", slug: "brand-media-entertainment", zh: "影音内容", en: "Media & Entertainment" },
  { heading: "Mobility & Travel", slug: "brand-mobility-travel", zh: "出行", en: "Mobility & Travel" },
  { heading: "Health & Fitness", slug: "brand-health-fitness", zh: "健康运动", en: "Health & Fitness" },
  { heading: "Fintech & Payments", slug: "brand-fintech-payments", zh: "金融支付", en: "Fintech & Payments" },
];

const CATEGORY_BY_HEADING = new Map(CATEGORIES.map((item) => [item.heading, item]));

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

function pickFirst(map, keys) {
  for (const key of keys) {
    if (map[key]) return map[key];
  }
  return null;
}

/** Parse a YAML frontmatter `colors:` block plus `appearance`/font hints. */
function parseFrontmatter(md) {
  const colors = {};
  let appearance = "";
  let fontFamily = "";
  const lines = String(md ?? "").split(/\r?\n/);
  let inFrontmatter = false;
  let inColors = false;
  for (const line of lines) {
    if (line.trim() === "---") {
      if (!inFrontmatter) {
        inFrontmatter = true;
        continue;
      }
      break;
    }
    if (!inFrontmatter) continue;
    const appearanceMatch = line.match(/^appearance:\s*["']?([^"'\n#]+)/i);
    if (appearanceMatch) appearance = appearanceMatch[1].trim().toLowerCase();
    const fontMatch = line.match(/^fontFamily:\s*["']?([^"'\n]+)/i);
    if (fontMatch) fontFamily = fontMatch[1].trim();
    if (/^colors:\s*$/.test(line)) {
      inColors = true;
      continue;
    }
    if (inColors && /^\S/.test(line)) inColors = false;
    if (!inColors) continue;
    const kv = line.match(/^\s+([a-zA-Z0-9_-]+):\s*["']?(#[0-9a-fA-F]{3,8})["']?/);
    if (kv) {
      const hex = normalizeHex(kv[2]);
      if (hex) colors[kv[1].toLowerCase()] = hex;
    }
  }
  return { colors, appearance, fontFamily };
}

/**
 * Collect color-ish table rows: the first two cells become searchable keys and
 * every hex in the row is registered under those keys.
 */
function parseTableColors(md) {
  const map = {};
  const ordered = [];
  const keysByHex = new Map();
  const lines = String(md ?? "").split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim().startsWith("|")) continue;
    const hexes = line.match(/#[0-9a-fA-F]{3,8}/g) ?? [];
    if (!hexes.length) continue;
    const cells = line
      .split("|")
      .map((cell) => cell.trim())
      .filter(Boolean);
    if (cells.length < 2) continue;
    const label = cells
      .slice(0, 2)
      .join(" ")
      .toLowerCase()
      .replace(/[`*_]/g, "");
    const keys = new Set([label]);
    for (const word of label.match(/[a-z0-9][a-z0-9-]*/g) ?? []) {
      if (word.length > 1) keys.add(word);
    }
    for (const rawHex of hexes) {
      const hex = normalizeHex(rawHex);
      if (!hex) continue;
      ordered.push(hex);
      keysByHex.set(hex, new Set([...(keysByHex.get(hex) ?? []), ...keys]));
      for (const key of keys) if (!(key in map)) map[key] = hex;
    }
  }
  return { map, ordered, keysByHex };
}

function derivePalette({ md, accent, modeHint }) {
  const frontmatter = parseFrontmatter(md);
  const table = parseTableColors(md);
  const colors = { ...table.map, ...frontmatter.colors };
  const all = [...Object.values(frontmatter.colors), ...table.ordered].filter(Boolean);

  const paper =
    pickFirst(colors, ["canvas", "background", "bg", "paper", "base", "air", "surface-0", "surface"]) ||
    all[0] ||
    "#F7F7F5";
  const isDark = modeHint === "dark" || luminance(paper) < 0.25;

  const white =
    pickFirst(colors, ["surface", "card", "panel", "surface-1", "elevated", "white"]) ||
    (isDark ? mixHex(paper, "#FFFFFF", 0.08) : mixHex(paper, "#FFFFFF", 0.72));

  const soft =
    pickFirst(colors, ["surface-2", "surface-variant", "muted", "soft", "chip", "well", "fill", "hover"]) ||
    (isDark ? mixHex(paper, "#FFFFFF", 0.14) : mixHex(paper, "#000000", 0.06));

  let ink =
    pickFirst(colors, ["ink", "text", "foreground", "on-surface", "on-background", "fg", "label"]) ||
    (isDark ? "#F5F5F7" : "#111113");
  if (contrastRatio(paper, ink) < 4.5) ink = isDark ? "#F5F5F7" : "#111113";

  let secondary =
    pickFirst(colors, ["ink-2", "secondary", "text-muted", "muted-ink", "on-surface-variant", "subtle"]) ||
    mixHex(ink, paper, 0.36);
  if (contrastRatio(paper, secondary) < 3) secondary = mixHex(ink, paper, 0.28);

  const brand =
    normalizeHex(accent) ||
    pickFirst(colors, ["accent", "primary", "brand", "tint", "action", "cta", "highlight"]) ||
    (isDark ? "#E5E5E5" : "#18181B");
  const brandHover = mixHex(brand, isDark ? "#FFFFFF" : "#000000", 0.14);
  const brandInk = luminance(brand) > 0.42 ? "#111113" : "#FFFFFF";

  const line =
    pickFirst(colors, ["line", "hairline", "border", "divider", "outline", "rule", "separator", "stroke"]) ||
    mixHex(paper, ink, isDark ? 0.18 : 0.14);

  return {
    colors: { paper, white, soft, ink, secondary, brand, brandHover, brandInk, line },
    mode: isDark ? "dark" : "light",
  };
}

const FONT_HINT = /(Inter|SF Pro|SF Mono|PingFang|Sora|Space Grotesk|Manrope|Fraunces|JetBrains Mono|IBM Plex|Helvetica|Geist|Suisse|Söhne|Sohne|Circular|Graphik|Canela|Tiempos|Neue|Aktiv|Untitled Sans|National|Whyte|Berkeley|Chivo|DM Sans|Instrument|Satoshi|General Sans|Cabinet Grotesk|Recoleta|Editorial New|Noto Sans|Source Han|思源黑体)/i;

function parseFont(md, frontmatterFont) {
  if (frontmatterFont) return frontmatterFont.slice(0, 40);
  const match = String(md ?? "").match(FONT_HINT);
  return match ? match[1] : "Inter";
}

function firstHeading(md) {
  return String(md ?? "").match(/^#\s+(.+)$/m)?.[1]?.trim() ?? "";
}

function taglineFromHeading(heading, name) {
  const rest = heading
    .replace(/^Design System Inspiration of\s+/i, "")
    .replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), "")
    .replace(/^[\s·—–-]+/, "")
    .replace(/\([^)]*\)/g, "")
    .trim();
  return rest.slice(0, 90);
}

function readCatalog(dir) {
  const readmePath = dir.endsWith("README.md") ? dir : join(dir, "README.md");
  const baseDir = dirname(readmePath);
  const lines = readFileSync(readmePath, "utf8").split(/\r?\n/);
  const rows = [];
  let current = null;
  for (const line of lines) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      current = CATEGORY_BY_HEADING.get(heading[1].trim()) ?? null;
      continue;
    }
    if (!current) continue;
    const match = line.match(
      /^\|\s*\*\*(.+?)\*\*\s*\|\s*(Light|Dark)\s*\|\s*`?(#[0-9a-fA-F]{3,8})`?\s*\|\s*\[`?([^`\]]+)`?\]\(([^)]+)\)\s*\|\s*\[[^\]]*\]\(([^)]+)\)/,
    );
    if (!match) continue;
    rows.push({
      category: current,
      name: match[1].replace(/\*/g, "").trim(),
      readmeMode: match[2].toLowerCase(),
      accent: match[3],
      specPath: match[4],
      designPath: match[5],
      previewUrl: match[6],
    });
  }
  return { baseDir, rows };
}

const input = process.argv[2];
if (!input) {
  console.error("Usage: node scripts/import-stringers-brands.mjs /path/to/stringers/design-md");
  process.exit(1);
}
const inputPath = resolve(input);
if (!existsSync(inputPath)) {
  console.error(`Input not found: ${inputPath}`);
  process.exit(1);
}

const { baseDir, rows } = readCatalog(statSync(inputPath).isDirectory() ? inputPath : inputPath);
const seen = new Set();
const brands = [];
mkdirSync(DOCS_DIR, { recursive: true });

function localReference(slug) {
  for (const extension of REFERENCE_EXTENSIONS) {
    const file = join(REFERENCE_DIR, `${slug}.${extension}`);
    if (existsSync(file)) return `${REFERENCE_BASE}${slug}.${extension}`;
  }
  return null;
}

for (const row of rows) {
  const slug = basename(dirname(row.specPath));
  if (!slug || seen.has(slug)) continue;
  seen.add(slug);
  const mdPath = join(baseDir, row.specPath.replace(/^design-md\//, ""));
  const md = existsSync(mdPath) ? readFileSync(mdPath, "utf8") : "";
  if (!md.trim()) continue;
  const frontmatter = parseFrontmatter(md);
  const { colors, mode } = derivePalette({
    md,
    accent: row.accent,
    modeHint: frontmatter.appearance.includes("dark") ? "dark" : row.readmeMode,
  });
  const heading = firstHeading(md);
  const taglineZh = taglineFromHeading(heading, row.name);
  const docDir = join(DOCS_DIR, slug);
  mkdirSync(docDir, { recursive: true });
  writeFileSync(join(docDir, "DESIGN.md"), md, "utf8");
  brands.push({
    id: `brand-${slug}`,
    slug,
    name: row.name,
    tagline: `Inspired by ${row.name}`,
    taglineZh: taglineZh || `${row.name} 设计语言`,
    fits: `${row.category.zh} / ${row.category.en}`,
    mode,
    appTypes: [row.category.slug],
    // Reference imagery is generated by us (see scripts/generate-brand-references.mjs);
    // DESIGN.md and its generated cover both live on our own origin.
    coverImage: localReference(slug),
    cardUrl: `${DOCS_BASE}${slug}/DESIGN.md`,
    designMdUrl: `${DOCS_BASE}${slug}/DESIGN.md`,
    referenceUrl: null,
    sourceUrl: `${DOCS_BASE}${slug}/DESIGN.md`,
    upstreamSlug: slug,
    sourceName: "Stringers",
    colors,
    font: parseFont(md, frontmatter.fontFamily),
  });
}

const output = `/**
 * Lightweight index of Stringers brand design systems (${brands.length} brands).
 * Generated from the design-md catalog via scripts/import-stringers-brands.mjs.
 * DESIGN.md documents are served from public/community/design-md and load on demand.
 */

export const STRINGERS_BRAND_TYPES = Object.freeze(${JSON.stringify(
  CATEGORIES.map(({ slug, zh, en }) => ({ slug, zh, en })),
  null,
  2,
)});

export const STRINGERS_BRANDS = Object.freeze(${JSON.stringify(brands)});
`;

writeFileSync(OUT_FILE, output, "utf8");
console.log(
  `Wrote ${brands.length} brands (${(Buffer.byteLength(output) / 1024).toFixed(1)} KB) to ${OUT_FILE}`,
);
