import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CN_DESIGN_SYSTEMS, CATALOG_DESIGN_SYSTEMS } from "../../src/canvas/design_systems.js";
import { CN_STYLES } from "../../src/canvas/cn_styles_index.js";
import { STRINGERS_APP_TYPES } from "../../src/canvas/stringers_styles_index.js";

const PUBLIC = resolve(dirname(fileURLToPath(import.meta.url)), "../../public");

describe("cn-* styles are wired into the catalog", () => {
  it("registers every cn-* style in the community catalog", () => {
    expect(CN_STYLES).toHaveLength(22);
    expect(Object.keys(CN_DESIGN_SYSTEMS)).toHaveLength(22);
    for (const style of CN_STYLES) {
      expect(CATALOG_DESIGN_SYSTEMS[style.id], style.id).toBeDefined();
    }
  });

  it("points every style at a DESIGN.md, a thumbnail cover, and two full reference images", () => {
    for (const style of CN_STYLES) {
      const system = CN_DESIGN_SYSTEMS[style.id];
      expect(system.cardUrl, style.id).toBe(`community/design-md/${style.slug}/DESIGN.md`);
      expect(existsSync(resolve(PUBLIC, system.cardUrl)), `${style.id} DESIGN.md`).toBe(true);
      expect(existsSync(resolve(PUBLIC, system.coverImage)), `${style.id} thumbnail`).toBe(true);
      const labels = system.previews.map((shot) => shot.label);
      expect(labels, style.id).toEqual(["Mobile", "Web"]);
      for (const shot of system.previews) {
        expect(existsSync(resolve(PUBLIC, shot.src)), `${style.id} ${shot.label}`).toBe(true);
      }
    }
  });

  it("keeps the style names in Chinese and free of slug text", () => {
    for (const style of CN_STYLES) {
      expect(style.name, style.id).not.toMatch(/^cn-/);
      expect(style.nameZh, style.id).toMatch(/[\u4e00-\u9fff]/);
    }
  });

  it("takes fits from the spec's use-case section instead of repeating the tagline", () => {
    for (const style of CN_STYLES) {
      expect(style.fits, style.id).toBeTruthy();
      expect(style.fits, style.id).not.toBe(style.tagline);
    }
  });

  it("uses the 640 card preview while the detail previews stay full size", () => {
    for (const style of CN_STYLES) {
      if (!style.cardPreview) continue;
      expect(existsSync(resolve(PUBLIC, style.cardPreview)), style.id).toBe(true);
      const system = CN_DESIGN_SYSTEMS[style.id];
      expect(system.cardPreview, style.id).toBe(style.cardPreview);
      expect(system.previews[0].src, style.id).toBe(`community/brand-references/${style.slug}-cn-mobile.avif`);
    }
  });

  it("puts every style in one of the gallery's aesthetic families", () => {
    const families = new Set(STRINGERS_APP_TYPES.map((item) => item.slug));
    for (const style of CN_STYLES) {
      expect(style.appTypes, style.id).toHaveLength(1);
      expect(families.has(style.appTypes[0]), `${style.id} -> ${style.appTypes[0]}`).toBe(true);
    }
  });

  it("has one DESIGN.md directory per indexed style and no orphans", () => {
    const dirs = readdirSync(resolve(PUBLIC, "community/design-md"))
      .filter((name) => name.startsWith("cn-"))
      .sort();
    expect(dirs).toEqual(CN_STYLES.map((style) => style.slug).sort());
  });

  it("keeps the palette table and content block in sync with the frontmatter", () => {
    for (const style of CN_STYLES) {
      const md = readFileSync(resolve(PUBLIC, "community/design-md", style.slug, "DESIGN.md"), "utf8");
      const fm = md.split(/^---$/m)[1] ?? "";
      const declared = [...fm.matchAll(/^\s{2}[\w-]+:\s*"(#[0-9A-Fa-f]{6})"/gm)].map((m) => m[1].toUpperCase());
      const table = md.match(/^## 配色 token\n([\s\S]*?)(?=^## )/m)?.[1] ?? "";
      const tableHexes = new Set([...table.matchAll(/#[0-9A-Fa-f]{6}/g)].map((m) => m[0].toUpperCase()));
      expect(declared.length, `${style.id} frontmatter colours`).toBeGreaterThan(0);
      for (const hex of declared) {
        expect(tableHexes.has(hex), `${style.id} table lists ${hex}`).toBe(true);
      }
      const content = fm.match(/^content:\n((?:  .*\n?)*)/m)?.[1] ?? "";
      expect((content.match(/^\s{2}[\w-]+:/gm) ?? []).length, `${style.id} content fields`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("cn-* brief is fully resolved", () => {
  it("never writes undefined into the prompt for any cn-* style", async () => {
    const { buildDesignSystemBrief } = await import("../../src/canvas/design_systems.js");
    for (const style of CN_STYLES) {
      const system = CN_DESIGN_SYSTEMS[style.id];
      const brief = buildDesignSystemBrief(system, { locale: "zh" });
      expect(brief, style.id).not.toMatch(/undefined/);
    }
  });
});

describe("cn-* style mode follows the canvas", () => {
  it("marks a dark canvas as dark, whatever its first hex digit is", () => {
    const luminance = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const style of CN_STYLES) {
      const md = readFileSync(resolve(PUBLIC, "community/design-md", style.slug, "DESIGN.md"), "utf8");
      const canvas = md.match(/^\s+canvas:\s*"(#[0-9A-Fa-f]{6})"/m)?.[1];
      expect(canvas, `${style.id} declares canvas`).toBeTruthy();
      expect(style.mode, `${style.id} mode`).toBe(luminance(canvas) < 0.25 ? "dark" : "light");
    }
  });
});

describe("cn-* action text is readable", () => {
  it("keeps button text at 4.5:1 on every brand colour", () => {
    const luminance = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    for (const style of CN_STYLES) {
      expect(contrast(style.colors.brand, style.colors.brandInk), style.id).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("cn-* divider colour is its own hairline", () => {
  it("uses the spec's hairline, never the secondary text colour", async () => {
    const { readFileSync } = await import("node:fs");
    for (const style of CN_STYLES) {
      const system = CN_DESIGN_SYSTEMS[style.id];
      const md = readFileSync(resolve(PUBLIC, "community/design-md", style.slug, "DESIGN.md"), "utf8");
      const declared = md.match(/^\s+hairline:\s*"(#[0-9A-Fa-f]{6})"/m)?.[1];
      expect(declared, `${style.id} declares hairline`).toBeTruthy();
      expect(system.tokens.primitive.colors.line ?? system.tokens.primitive.colors.paper, style.id).toBeTruthy();
      expect(style.colors.line, style.id).toBe(declared);
      expect(style.colors.line.toLowerCase(), style.id).not.toBe(style.colors.secondary?.toLowerCase());
    }
  });
});

