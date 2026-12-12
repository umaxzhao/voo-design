#!/usr/bin/env node
/**
 * Validates every community catalog index the registry ships (Stringers
 * styles, Stringers brands, getdesign, ScreenBench and cn-*): duplicate ids or
 * slugs, missing required fields, and malformed entries.
 *
 *   npm run check:indexes
 *
 * Exits 1 when any index has a problem. Imported by
 * tests/unit/design_indexes_check.test.js so CI covers it with `npm test`.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { STRINGERS_APP_TYPES, STRINGERS_STYLES } from "../src/canvas/stringers_styles_index.js";
import { STRINGERS_BRAND_TYPES, STRINGERS_BRANDS } from "../src/canvas/stringers_brands_index.js";
import { SCREENBENCH_STYLES } from "../src/canvas/screenbench_styles_index.js";
import { GETDESIGN_MD_CATEGORIES, GETDESIGN_MD_SYSTEMS } from "../src/canvas/getdesign_md_index.js";
import { CN_STYLES } from "../src/canvas/cn_styles_index.js";
import { buildCnEntries } from "./build-cn-styles-index.mjs";
import { buildGetdesignSystems } from "./build-getdesign-index.mjs";
import { imageHeaderSize } from "../src/canvas/editor/image_header_size.js";

const ROOT = resolve(import.meta.dirname ?? new URL("..", import.meta.url).pathname, "..");
const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * Every palette role the semantic tokens resolve (surfaceMuted, textMuted,
 * divider, actionHover, actionText), shared by every catalog check: a
 * per-check list is how Stringers and getdesign kept validating only
 * paper/ink/brand after the cn check was widened.
 */
const PALETTE_ROLES = ["paper", "white", "soft", "ink", "secondary", "line", "brand", "brandHover", "brandInk"];

function duplicates(values) {
  const seen = new Set();
  const repeated = new Set();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

function localSpec(slug) {
  const file = resolve(ROOT, "public/community/design-md", slug, "DESIGN.md");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

export function checkStringers(entries = Object.values(STRINGERS_STYLES)) {
  const families = new Set(STRINGERS_APP_TYPES.map((item) => item.slug));
  const slugOf = (entry) => entry.cardUrl?.split("/").at(-1)?.replace(/\.md$/, "") ?? entry.id;
  const problems = [];
  for (const slug of duplicates(entries.map((entry) => entry.id))) problems.push(`duplicate id ${slug}`);
  for (const slug of duplicates(entries.map(slugOf))) problems.push(`duplicate slug ${slug}`);
  for (const entry of entries) {
    if (!entry.name) problems.push(`${entry.id}: no name`);
    if (!entry.font) problems.push(`${entry.id}: no font`);
    if (!["light", "dark"].includes(entry.mode)) problems.push(`${entry.id}: bad mode`);
    for (const role of PALETTE_ROLES) if (!HEX.test(entry.colors?.[role] ?? "")) problems.push(`${entry.id}: bad ${role}`);
    if (!(entry.appTypes ?? []).length) problems.push(`${entry.id}: no appTypes`);
    for (const type of entry.appTypes ?? []) if (!families.has(type)) problems.push(`${entry.id}: unknown family ${type}`);
    const spec = localSpec(slugOf(entry));
    if (spec) {
      const name = spec.match(/^name:\s*"?([^"\n]+)"?$/m)?.[1]?.trim();
      if (name && name !== slugOf(entry)) problems.push(`${entry.id}: DESIGN.md name ${name}`);
    }
  }
  return { entries: entries.length, uniqueIds: new Set(entries.map((entry) => entry.id)).size, uniqueSlugs: new Set(entries.map(slugOf)).size, problems };
}

/**
 * The ScreenBench and Stringers brand indexes share the Stringers entry shape
 * (and CATALOG_DESIGN_SYSTEMS ships both), so they get the same structural
 * gate. `slugOf` differs per index: ScreenBench has no per-entry slug field,
 * while a brand's spec lives under its own slug.
 */
export function checkScreenbench(entries = SCREENBENCH_STYLES) {
  return checkCatalogIndex("ScreenBench", entries, {
    families: new Set(STRINGERS_APP_TYPES.map((item) => item.slug)),
    slugOf: (entry) => entry.id,
  });
}

export function checkStringersBrands(entries = STRINGERS_BRANDS) {
  return checkCatalogIndex("Stringers brands", entries, {
    families: new Set(STRINGERS_BRAND_TYPES.map((item) => item.slug)),
    slugOf: (entry) => entry.slug ?? entry.id,
    // A brand's cardUrl is a local DESIGN.md; the cn check already required
    // its spec to exist, but the brand check only validated the entry shape,
    // so a renamed or deleted spec kept serving a dead card.
    specOf: (entry) => entry.cardUrl ?? `community/design-md/${entry.slug ?? entry.id}/DESIGN.md`,
  });
}

/** Shared shape check for the two catalog indexes built like Stringers. */
function checkCatalogIndex(label, entries, { families, slugOf, specOf }) {
  const problems = [];
  for (const slug of duplicates(entries.map((entry) => entry.id))) problems.push(`duplicate id ${slug}`);
  for (const slug of duplicates(entries.map(slugOf))) problems.push(`duplicate slug ${slug}`);
  for (const entry of entries) {
    if (!entry.name) problems.push(`${entry.id}: no name`);
    if (!entry.font) problems.push(`${entry.id}: no font`);
    if (!["light", "dark"].includes(entry.mode)) problems.push(`${entry.id}: bad mode`);
    for (const role of PALETTE_ROLES) if (!HEX.test(entry.colors?.[role] ?? "")) problems.push(`${entry.id}: bad ${role}`);
    if (!(entry.appTypes ?? []).length) problems.push(`${entry.id}: no appTypes`);
    for (const type of entry.appTypes ?? []) if (!families.has(type)) problems.push(`${entry.id}: unknown family ${type}`);
    if (specOf) {
      const spec = specOf(entry);
      if (!spec || !existsSync(resolve(ROOT, "public", spec))) problems.push(`${entry.id}: no DESIGN.md`);
    }
  }
  return { label, entries: entries.length, uniqueIds: new Set(entries.map((entry) => entry.id)).size, uniqueSlugs: new Set(entries.map(slugOf)).size, problems };
}

export function checkGetdesign(entries = Object.values(GETDESIGN_MD_SYSTEMS)) {
  const categories = new Set(GETDESIGN_MD_CATEGORIES.map((item) => item.slug));
  const slugOf = (entry) => entry.cardUrl?.split("/").at(-2) ?? entry.id.replace(/^gd-/, "");
  const problems = [];
  for (const slug of duplicates(entries.map((entry) => entry.id))) problems.push(`duplicate id ${slug}`);
  for (const slug of duplicates(entries.map(slugOf))) problems.push(`duplicate slug ${slug}`);
  for (const entry of entries) {
    if (!entry.name) problems.push(`${entry.id}: no name`);
    if (!entry.font) problems.push(`${entry.id}: no font`);
    if (!["light", "dark"].includes(entry.mode)) problems.push(`${entry.id}: bad mode`);
    for (const role of PALETTE_ROLES) if (!HEX.test(entry.colors?.[role] ?? "")) problems.push(`${entry.id}: bad ${role}`);
    if (!(entry.appTypes ?? []).length) problems.push(`${entry.id}: no appTypes`);
    for (const type of entry.appTypes ?? []) if (!categories.has(type)) problems.push(`${entry.id}: unknown category ${type}`);
    if (entry.cardUrl && !/^https:\/\/[^\s]+\/DESIGN\.md$/.test(entry.cardUrl)) problems.push(`${entry.id}: bad cardUrl`);
  }
  return { entries: entries.length, uniqueIds: new Set(entries.map((entry) => entry.id)).size, uniqueSlugs: new Set(entries.map(slugOf)).size, withoutSpec: entries.filter((entry) => !entry.cardUrl).length, problems };
}

const CN_RADIUS_ROLES = ["chip", "card", "button", "panel"];
const CN_TYPE_ROLES = ["hero", "title", "body", "caption"];

export function checkCn(entries = CN_STYLES) {
  const families = new Set(STRINGERS_APP_TYPES.map((item) => item.slug));
  const problems = [];
  for (const slug of duplicates(entries.map((entry) => entry.id))) problems.push(`duplicate id ${slug}`);
  for (const slug of duplicates(entries.map((entry) => entry.slug))) problems.push(`duplicate slug ${slug}`);
  for (const entry of entries) {
    if (!entry.name) problems.push(`${entry.id}: no name`);
    if (!entry.nameZh) problems.push(`${entry.id}: no Chinese name`);
    if (!entry.font) problems.push(`${entry.id}: no font`);
    if (!["light", "dark"].includes(entry.mode)) problems.push(`${entry.id}: bad mode`);
    for (const role of PALETTE_ROLES) if (!HEX.test(entry.colors?.[role] ?? "")) problems.push(`${entry.id}: bad ${role}`);
    if (!(entry.appTypes ?? []).length) problems.push(`${entry.id}: no appTypes`);
    for (const type of entry.appTypes ?? []) if (!families.has(type)) problems.push(`${entry.id}: unknown family ${type}`);
    for (const role of CN_RADIUS_ROLES) if (!Number.isFinite(entry.radius?.[role])) problems.push(`${entry.id}: radius missing ${role}`);
    const scale = entry.typeScale ?? {};
    for (const role of CN_TYPE_ROLES) if (!Number.isFinite(scale[role])) problems.push(`${entry.id}: type missing ${role}`);
    if (CN_TYPE_ROLES.every((role) => Number.isFinite(scale[role])) && !(scale.hero > scale.title && scale.title > scale.body && scale.body >= scale.caption)) {
      problems.push(`${entry.id}: type scale out of order`);
    }
    const spec = localSpec(entry.slug);
    if (!spec) {
      problems.push(`${entry.id}: no DESIGN.md`);
    } else {
      const name = spec.match(/^name:\s*"?([^"\n]+)"?$/m)?.[1]?.trim();
      if (name && name !== entry.slug) problems.push(`${entry.id}: DESIGN.md name ${name}`);
      const heading = spec.match(/^#\s+(.+?)\s+·\s+设计规范/m)?.[1];
      if (heading && entry.nameZh && heading !== entry.nameZh) problems.push(`${entry.id}: DESIGN.md heading ${heading}`);
    }
    const references = [
      [entry.coverImage, { width: 480, height: 270 }],
      [entry.cardPreview, { width: 640, height: 360 }],
      [`community/brand-references/${entry.slug}-cn-mobile.avif`, { width: 1536, height: 864 }],
      [`community/brand-references/${entry.slug}-cn-web.avif`, { width: 1536, height: 864 }],
    ];
    for (const [file, expected] of references) {
      if (!file) continue;
      const full = resolve(ROOT, "public", file);
      if (!existsSync(full)) {
        problems.push(`${entry.id}: missing reference ${file}`);
        continue;
      }
      const actual = imageHeaderSize(readFileSync(full));
      if (!actual) problems.push(`${entry.id}: unreadable reference ${file}`);
      else if (actual.width !== expected.width || actual.height !== expected.height) {
        problems.push(`${entry.id}: ${file} is ${actual.width}x${actual.height}, expected ${expected.width}x${expected.height}`);
      }
    }
  }
  return { entries: entries.length, uniqueIds: new Set(entries.map((entry) => entry.id)).size, uniqueSlugs: new Set(entries.map((entry) => entry.slug)).size, problems };
}

/**
 * Every field the generator can emit, including ones added later: comparing a
 * fixed list let coverImage and cardPreview drift silently when a spec's
 * reference images were regenerated.
 */
function driftedFields(actual, expected) {
  const fields = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...fields]
    .filter((field) => JSON.stringify(actual[field]) !== JSON.stringify(expected[field]))
    .sort();
}

/**
 * Compares the committed cn index with what the DESIGN.md frontmatter produces
 * today, so editing a spec without regenerating the index is a hard failure.
 */
export function checkCnIndexSync(entries = CN_STYLES, generated = buildCnEntries()) {
  const indexed = new Map(entries.map((entry) => [entry.id, entry]));
  const sourceIds = new Set(generated.map((entry) => entry.id));
  const problems = [];
  for (const expected of generated) {
    const actual = indexed.get(expected.id);
    if (!actual) {
      problems.push(`${expected.id}: missing from index`);
      continue;
    }
    const changed = driftedFields(actual, expected);
    if (changed.length) problems.push(`${expected.id}: index out of date (${changed.join(", ")})`);
  }
  for (const entry of entries) if (!sourceIds.has(entry.id)) problems.push(`${entry.id}: no DESIGN.md`);
  return { entries: entries.length, problems };
}

/**
 * Compares the committed getdesign index with what its DESIGN.md specs produce
 * today, so editing a spec without regenerating the index is a hard failure.
 * Unlike the cn-* index most getdesign systems have no local spec, so only a
 * missing entry is reported; `localSpec` is generator bookkeeping, not data.
 */
export function checkGetdesignIndexSync(entries = Object.values(GETDESIGN_MD_SYSTEMS), generated = buildGetdesignSystems()) {
  const indexed = new Map(entries.map((entry) => [entry.id, entry]));
  const problems = [];
  for (const { localSpec, ...expected } of generated) {
    const actual = indexed.get(expected.id);
    if (!actual) {
      problems.push(`${expected.id}: missing from index`);
      continue;
    }
    const changed = driftedFields(actual, expected);
    if (changed.length) problems.push(`${expected.id}: index out of date (${changed.join(", ")})`);
  }
  return { entries: entries.length, problems };
}

/**
 * Every catalog index the registry serves, keyed by the name the CLI prints.
 * One list so a newly shipped index cannot be added to the registry but
 * forgotten by the gate (which is exactly how ScreenBench and the brand index
 * stayed unchecked while their entries reached the design system).
 */
export function checkCatalog() {
  const indexes = {
    stringers: checkStringers(),
    "stringers-brands": checkStringersBrands(),
    screenbench: checkScreenbench(),
    getdesign: checkGetdesign(),
    cn: checkCn(),
  };
  indexes.getdesign.problems.push(...checkGetdesignIndexSync().problems);
  indexes.cn.problems.push(...checkCnIndexSync().problems);
  const problems = Object.entries(indexes).flatMap(([name, index]) =>
    index.problems.map((problem) => `${name}: ${problem}`),
  );
  return { indexes, problems };
}

export function checkDesignIndexes() {
  const { indexes, problems } = checkCatalog();
  return { ...indexes, problems };
}

/**
 * Compare a filesystem path with a file: URL path regardless of platform
 * separators: on Windows argv[1] is `C:\\repo\\scripts\\x.mjs` while the URL
 * yields `C:/repo/scripts/x.mjs` (or `/C:/…` when read on POSIX).
 */
function pathKey(value) {
  return value.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/([A-Za-z]:)/, "$1");
}

/** fileURLToPath, but a POSIX-style URL stays readable on Windows. */
function modulePath(moduleUrl) {
  try {
    return fileURLToPath(moduleUrl);
  } catch {
    // `file:///repo/...` has no drive letter, which Windows rejects as a
    // non-absolute file URL; its pathname is still the path the caller meant.
    return decodeURIComponent(new URL(moduleUrl).pathname);
  }
}

/** Whether this module is the file node was asked to run. */
export function isMainModule(entry = process.argv[1], moduleUrl = import.meta.url) {
  if (!entry) return false;
  // A drive-letter path is absolute on Windows but relative to `path.resolve`
  // when this module is read on POSIX (and the reverse for a leading slash).
  const absolute = /^(?:[A-Za-z]:[\\/]|[\\/])/.test(entry);
  const entryPath = absolute ? entry : resolve(entry);
  return pathKey(entryPath) === pathKey(modulePath(moduleUrl));
}

if (isMainModule()) {
  const { indexes, problems } = checkCatalog();
  for (const [name, index] of Object.entries(indexes)) {
    console.log(`${name}: ${index.entries} entries · ${index.uniqueIds} unique ids · ${index.uniqueSlugs} unique slugs · ${index.problems.length} problems`);
    for (const problem of index.problems.slice(0, 10)) console.log(`  - ${problem}`);
  }
  process.exitCode = problems.length ? 1 : 0;
}
