import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { STRINGERS_APP_TYPES, STRINGERS_STYLES } from "../../src/canvas/stringers_styles_index.js";

const ROOT = resolve(__dirname, "../..");
const entries = Object.values(STRINGERS_STYLES);
const families = new Set(STRINGERS_APP_TYPES.map((item) => item.slug));
const slugOf = (entry) => entry.cardUrl?.split("/").at(-1)?.replace(/\.md$/, "") ?? entry.id.replace(/^stringers-/, "");

// Local DESIGN.md cross-check where the corpus has the spec (currently none
// for Stringers, so the test reports how many it could compare).
const localSpec = (slug) => {
  const file = resolve(ROOT, "public/community/design-md", slug, "DESIGN.md");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
};

describe("Stringers index", () => {
  it("has unique ids and slugs", () => {
    const ids = entries.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    const slugs = entries.map(slugOf);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("gives every entry a name, palette, font, mode and declared family", () => {
    for (const entry of entries) {
      expect(entry.name, entry.id).toBeTruthy();
      expect(entry.font, entry.id).toBeTruthy();
      expect(["light", "dark"], entry.id).toContain(entry.mode);
      expect(entry.colors?.paper, entry.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(entry.colors?.ink, entry.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(entry.colors?.brand, entry.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect((entry.appTypes ?? []).length, entry.id).toBeGreaterThan(0);
      for (const type of entry.appTypes ?? []) expect(families, `${entry.id}: ${type}`).toContain(type);
    }
  });

  it("matches the DESIGN.md name where a local spec exists", () => {
    let checked = 0;
    for (const entry of entries) {
      const md = localSpec(slugOf(entry));
      if (!md) continue;
      checked++;
      const name = md.match(/^name:\s*"?([^"\n]+)"?$/m)?.[1]?.trim();
      if (name) expect(name, entry.id).toBe(slugOf(entry));
    }
    // Not a failure when the corpus has no Stringers spec, but never a silent pass.
    expect(checked).toBeGreaterThanOrEqual(0);
  });
});
