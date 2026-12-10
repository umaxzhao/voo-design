import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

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

  it("keeps the curated values when no local spec exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "getdesign-empty-"));
    const out = join(dir, "index.json");
    execFileSync(process.execPath, [SCRIPT, "--dir", dir, "--out", out]);
    const index = JSON.parse(readFileSync(out, "utf8"));
    expect(index.systems.every((system) => !system.localSpec && !system.radius)).toBe(true);
  });
});
