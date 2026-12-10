import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { GETDESIGN_MD_CATEGORIES, GETDESIGN_MD_SYSTEMS } from "../../src/canvas/getdesign_md_index.js";

const SCRIPT = resolve(__dirname, "../../scripts/build-getdesign-index.mjs");
const SPEC = `---
name: anthropic
radius: { chip: 999, card: 18, button: 12, panel: 24 }
type:
  hero: "Inter · 36pt · 700"
  body: "Inter · 15pt · 400"
---

# Anthropic
`;

describe("getdesign index builder", () => {
  it("refreshes the token fields of systems with a local spec", () => {
    const dir = mkdtempSync(join(tmpdir(), "getdesign-"));
    mkdirSync(join(dir, "anthropic"));
    writeFileSync(join(dir, "anthropic", "DESIGN.md"), SPEC);
    const out = join(dir, "index.json");
    execFileSync(process.execPath, [SCRIPT, "--dir", dir, "--out", out]);
    const index = JSON.parse(readFileSync(out, "utf8"));
    expect(Array.isArray(index.categories)).toBe(true);
    const anthropic = index.systems.find((system) => system.id === "gd-anthropic");
    expect(anthropic.localSpec).toBe(true);
    expect(anthropic.radius).toEqual({ chip: 999, card: 18, button: 12, panel: 24 });
    expect(anthropic.typeScale).toEqual({ hero: 48, body: 20 });
    expect(index.systems.filter((system) => system.localSpec)).toHaveLength(1);
  });

  it("writes a module equal to the curated index when there is nothing to refresh", async () => {
    const dir = mkdtempSync(join(tmpdir(), "getdesign-write-"));
    const out = join(dir, "index.mjs");
    execFileSync(process.execPath, [SCRIPT, "--dir", dir, "--write", out]);
    const generated = await import(pathToFileURL(out).href);
    expect(generated.GETDESIGN_MD_CATEGORIES).toEqual(GETDESIGN_MD_CATEGORIES);
    expect(generated.GETDESIGN_MD_SYSTEMS).toEqual(GETDESIGN_MD_SYSTEMS);
  });

  it("adds the refreshed fields only to the matching entry", async () => {
    const dir = mkdtempSync(join(tmpdir(), "getdesign-write2-"));
    mkdirSync(join(dir, "anthropic"));
    writeFileSync(join(dir, "anthropic", "DESIGN.md"), SPEC);
    const out = join(dir, "index.mjs");
    execFileSync(process.execPath, [SCRIPT, "--dir", dir, "--write", out]);
    const generated = await import(pathToFileURL(out).href);
    const anthropic = generated.GETDESIGN_MD_SYSTEMS.find((system) => system.id === "gd-anthropic");
    expect(anthropic.radius.card).toBe(18);
    expect(generated.GETDESIGN_MD_SYSTEMS.filter((system) => system.radius)).toHaveLength(1);
    expect(generated.GETDESIGN_MD_SYSTEMS.every((system) => !("localSpec" in system))).toBe(true);
  });

  it("keeps the curated values when no local spec exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "getdesign-empty-"));
    const out = join(dir, "index.json");
    execFileSync(process.execPath, [SCRIPT, "--dir", dir, "--out", out]);
    const index = JSON.parse(readFileSync(out, "utf8"));
    expect(index.systems.every((system) => !system.localSpec && !system.radius)).toBe(true);
  });
});
