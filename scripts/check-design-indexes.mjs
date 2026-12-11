#!/usr/bin/env node
/**
 * Validates the Stringers and getdesign catalog indexes: duplicate ids or
 * slugs, missing required fields, and malformed entries.
 *
 *   npm run check:indexes
 *
 * Exits 1 when any index has a problem. Imported by
 * tests/unit/design_indexes_check.test.js so CI covers it with `npm test`.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { STRINGERS_APP_TYPES, STRINGERS_STYLES } from "../src/canvas/stringers_styles_index.js";
import { GETDESIGN_MD_CATEGORIES, GETDESIGN_MD_SYSTEMS } from "../src/canvas/getdesign_md_index.js";

const ROOT = resolve(import.meta.dirname ?? new URL("..", import.meta.url).pathname, "..");
const HEX = /^#[0-9A-Fa-f]{6}$/;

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

export function checkStringers() {
  const entries = Object.values(STRINGERS_STYLES);
  const families = new Set(STRINGERS_APP_TYPES.map((item) => item.slug));
  const slugOf = (entry) => entry.cardUrl?.split("/").at(-1)?.replace(/\.md$/, "") ?? entry.id;
  const problems = [];
  for (const slug of duplicates(entries.map((entry) => entry.id))) problems.push(`duplicate id ${slug}`);
  for (const slug of duplicates(entries.map(slugOf))) problems.push(`duplicate slug ${slug}`);
  for (const entry of entries) {
    if (!entry.name) problems.push(`${entry.id}: no name`);
    if (!entry.font) problems.push(`${entry.id}: no font`);
    if (!["light", "dark"].includes(entry.mode)) problems.push(`${entry.id}: bad mode`);
    for (const role of ["paper", "ink", "brand"]) if (!HEX.test(entry.colors?.[role] ?? "")) problems.push(`${entry.id}: bad ${role}`);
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

export function checkGetdesign() {
  const entries = Object.values(GETDESIGN_MD_SYSTEMS);
  const categories = new Set(GETDESIGN_MD_CATEGORIES.map((item) => item.slug));
  const slugOf = (entry) => entry.cardUrl?.split("/").at(-2) ?? entry.id.replace(/^gd-/, "");
  const problems = [];
  for (const slug of duplicates(entries.map((entry) => entry.id))) problems.push(`duplicate id ${slug}`);
  for (const slug of duplicates(entries.map(slugOf))) problems.push(`duplicate slug ${slug}`);
  for (const entry of entries) {
    if (!entry.name) problems.push(`${entry.id}: no name`);
    if (!["light", "dark"].includes(entry.mode)) problems.push(`${entry.id}: bad mode`);
    for (const role of ["paper", "ink", "brand"]) if (!HEX.test(entry.colors?.[role] ?? "")) problems.push(`${entry.id}: bad ${role}`);
    if (!(entry.appTypes ?? []).length) problems.push(`${entry.id}: no appTypes`);
    for (const type of entry.appTypes ?? []) if (!categories.has(type)) problems.push(`${entry.id}: unknown category ${type}`);
    if (entry.cardUrl && !/^https:\/\/[^\s]+\/DESIGN\.md$/.test(entry.cardUrl)) problems.push(`${entry.id}: bad cardUrl`);
  }
  return { entries: entries.length, uniqueIds: new Set(entries.map((entry) => entry.id)).size, uniqueSlugs: new Set(entries.map(slugOf)).size, withoutSpec: entries.filter((entry) => !entry.cardUrl).length, problems };
}

export function checkDesignIndexes() {
  const stringers = checkStringers();
  const getdesign = checkGetdesign();
  return { stringers, getdesign, problems: [...stringers.problems.map((p) => `stringers: ${p}`), ...getdesign.problems.map((p) => `getdesign: ${p}`)] };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const report = checkDesignIndexes();
  for (const [name, index] of [["stringers", report.stringers], ["getdesign", report.getdesign]]) {
    console.log(`${name}: ${index.entries} entries · ${index.uniqueIds} unique ids · ${index.uniqueSlugs} unique slugs · ${index.problems.length} problems`);
    for (const problem of index.problems.slice(0, 10)) console.log(`  - ${problem}`);
  }
  process.exitCode = report.problems.length ? 1 : 0;
}
