#!/usr/bin/env node
/**
 * Refreshes the getdesign index token fields from local DESIGN.md specs.
 *
 *   node scripts/build-getdesign-index.mjs                     # summary
 *   node scripts/build-getdesign-index.mjs --out index.json    # full index
 *   node scripts/build-getdesign-index.mjs --dir <design-md>   # other corpus
 *
 * The curated metadata (names, taglines, categories, colours) stays
 * hand-written; this only fills radius and typeScale where a local spec
 * exists. Without local specs the output keeps the current values.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { GETDESIGN_MD_CATEGORIES, GETDESIGN_MD_SYSTEMS } from "../src/canvas/getdesign_md_index.js";
import { specRadius, specTypeScale } from "./lib/spec_tokens.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => { const index = args.indexOf(name); return index === -1 ? fallback : args[index + 1] ?? fallback; };
const dir = resolve(opt("--dir", "public/community/design-md"));
const outPath = opt("--out", null);

const frontmatter = (md) => md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";

const systems = Object.values(GETDESIGN_MD_SYSTEMS).map((system) => {
  const slug = system.cardUrl?.split("/").slice(-2)[0] ?? null;
  const file = slug ? resolve(dir, slug, "DESIGN.md") : null;
  if (!file || !existsSync(file)) return { ...system, localSpec: false };
  const fm = frontmatter(readFileSync(file, "utf8"));
  return {
    ...system,
    localSpec: true,
    ...(specRadius(fm) ? { radius: specRadius(fm) } : {}),
    ...(specTypeScale(fm) ? { typeScale: specTypeScale(fm) } : {}),
  };
});
const local = systems.filter((system) => system.localSpec).length;
const index = { categories: GETDESIGN_MD_CATEGORIES, systems };

if (outPath) writeFileSync(resolve(outPath), JSON.stringify(index, null, 2));
console.log(`getdesign: ${systems.length} systems · ${local} with a local spec${outPath ? ` · wrote ${outPath}` : ""}`);
