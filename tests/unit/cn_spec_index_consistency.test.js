import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CN_STYLES } from "../../src/canvas/cn_styles_index.js";
import { buildCnStyles } from "../../scripts/build-cn-styles-index.mjs";
import { CN_DESIGN_SYSTEMS, buildCatalogDesignSystems } from "../../src/canvas/design_systems.js";
import { STRINGERS_STYLES } from "../../src/canvas/stringers_styles_index.js";
import { STRINGERS_APP_TYPES } from "../../src/canvas/stringers_styles_index.js";

const ROOT = resolve(__dirname, "../..");
const spec = (slug) => readFileSync(resolve(ROOT, "public/community/design-md", slug, "DESIGN.md"), "utf8");
const frontmatter = (md) => md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
const field = (fm, key) => fm.match(new RegExp(`^${key}:\\s*"?(.*?)"?$`, "m"))?.[1]?.trim() ?? "";
const colour = (fm, key) => fm.match(new RegExp(`^\\s+${key}:\\s*"(#[0-9A-Fa-f]{6})"`, "m"))?.[1]?.toUpperCase() ?? "";
const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
};

describe("cn DESIGN.md and index agree", () => {
  it("keeps the slug, heading and taglines in sync with the spec", () => {
    for (const style of CN_STYLES) {
      const md = spec(style.slug);
      const fm = frontmatter(md);
      expect(field(fm, "name"), style.slug).toBe(style.slug);
      const heading = md.match(/^#\s+(.+?)\s+·\s+设计规范/m)?.[1];
      expect(heading, style.slug).toBe(style.nameZh);
      const description = field(fm, "description");
      expect(description.startsWith(style.tagline), style.slug).toBe(true);
    }
  });

  it("maps the spec colours onto the indexed roles", () => {
    for (const style of CN_STYLES) {
      const fm = frontmatter(spec(style.slug));
      expect(style.colors.paper, style.slug).toBe(colour(fm, "canvas"));
      expect(style.colors.ink, style.slug).toBe(colour(fm, "ink"));
      expect(style.colors.line, style.slug).toBe(colour(fm, "hairline"));
      const roleNames = new Set(["canvas", "surface", "raised", "ink", "ink-2", "hairline"]);
      const firstAccent = [...fm.matchAll(/^\s+([\w-]+):\s*"(#[0-9A-Fa-f]{6})"/gm)].find((m) => !roleNames.has(m[1]))?.[2]?.toUpperCase();
      // The token table names the primary action, so it wins over frontmatter order.
      const table = spec(style.slug).split("## 配色 token")[1]?.split(/^## /m)[0] ?? "";
      const declared = [...table.matchAll(/^\|\s*([^|]+?)\s*\|\s*`(#[0-9A-Fa-f]{6})`\s*\|/gm)]
        .find((row) => /行动|按钮|CTA|主色/.test(row[1]))?.[2]?.toUpperCase();
      expect(style.colors.brand, style.slug).toBe(declared ?? firstAccent);
      expect(style.mode, style.slug).toBe(luminance(style.colors.paper) > 0.5 ? "light" : "dark");
    }
  });

  it("keeps the registered design system equal to the index entry", () => {
    for (const style of CN_STYLES) {
      const system = CN_DESIGN_SYSTEMS[style.id];
      expect(system, style.slug).toBeTruthy();
      expect(system.nameZh, style.slug).toBe(style.nameZh);
      expect(system.mode, style.slug).toBe(style.mode);
      expect(system.taglineZh, style.slug).toBe(style.taglineZh);
      const brand = system.tokens?.primitive?.colors?.brand ?? system.tokens?.colors?.brand;
      if (brand) expect(brand.toUpperCase(), style.slug).toBe(style.colors.brand.toUpperCase());
    }
  });

  it("carries the spec's radius and type scale", () => {
    for (const slug of ["cn-520-confession", "cn-618-party", "cn-anniversary-memory", "cn-blind-box"]) {
      const style = CN_STYLES.find((entry) => entry.slug === slug);
      const fm = frontmatter(spec(slug));
      const radius = Object.fromEntries([...fm.match(/^radius:\s*\{([^}]*)\}/m)[1].matchAll(/([\w-]+):\s*(\d+)/g)].map((match) => [match[1], Number(match[2])]));
      expect(style.radius, slug).toEqual(radius);
      const typeBlock = fm.match(/^type:\n((?:  .*\n?)*)/m)[1];
      const typeScale = Object.fromEntries(
        typeBlock.split("\n")
          .map((line) => line.match(/^\s+([\w-]+):\s*"([^"]+)"/))
          .filter(Boolean)
          .map((match) => { const pt = Number(match[2].match(/([\d.]+)pt/)?.[1]); return Number.isFinite(pt) ? [match[1], Math.round((pt * 4) / 3)] : null; })
          .filter(Boolean),
      );
      expect(style.typeScale, slug).toEqual(typeScale);
    }
  });

  it("builds the design system tokens from the spec radius and type", () => {
    for (const slug of ["cn-520-confession", "cn-618-party", "cn-anniversary-memory", "cn-blind-box"]) {
      const style = CN_STYLES.find((entry) => entry.slug === slug);
      const fm = frontmatter(spec(slug));
      const card = Number(fm.match(/radius:\s*\{[^}]*card:\s*(\d+)/)[1]);
      const panel = Number(fm.match(/radius:\s*\{[^}]*panel:\s*(\d+)/)[1]);
      const body = Math.round((Number(fm.match(/body:\s*"[^"]*?([\d.]+)pt/)[1]) * 4) / 3);
      const tokens = CN_DESIGN_SYSTEMS[style.id].tokens.primitive;
      expect(tokens.radius.card, slug).toBe(card);
      expect(tokens.radius.panel, slug).toBe(panel);
      expect(tokens.type.mobile.body, slug).toBe(body);
      expect(tokens.type.desktop.body, slug).toBe(body);
    }
  });

  it("uses spec radius and type for a non-cn catalog style too", () => {
    const base = Object.values(STRINGERS_STYLES)[0];
    const style = { ...base, radius: { card: 18, chip: 999, button: 12, panel: 26 }, typeScale: { hero: 44, title: 30, body: 17, caption: 13 } };
    const systems = buildCatalogDesignSystems([style], "Test");
    const tokens = systems[style.id].tokens.primitive;
    expect(tokens.radius).toMatchObject({ card: 18, pill: 999, control: 12, panel: 26 });
    expect(tokens.type.mobile).toMatchObject({ display: 44, title: 30, body: 17, caption: 13 });
    expect(tokens.type.desktop).toMatchObject({ display: 44, body: 17 });
  });

  it("derives the muted surface and hover roles instead of aliasing their base", () => {
    // surfaceMuted is the raised/soft surface and actionHover is the pressed
    // brand; copying canvas and brand into them makes both roles no-ops, so a
    // board or button that uses them renders flat.
    for (const style of CN_STYLES) {
      expect(style.colors.soft, style.slug).not.toBe(style.colors.paper);
      expect(style.colors.brandHover, style.slug).not.toBe(style.colors.brand);
    }
  });

  it("keeps the checked-in index equal to a fresh build from the specs", () => {
    // The index is generated, so a spec edit that is not followed by
    // `node scripts/build-cn-styles-index.mjs` must fail here instead of
    // shipping a gallery card that disagrees with its DESIGN.md.
    expect(CN_STYLES).toEqual(buildCnStyles());
  });

  it("uses a declared gallery family for every style", () => {
    const families = new Set(STRINGERS_APP_TYPES.map((item) => item.slug));
    for (const style of CN_STYLES) expect(families, style.slug).toContain(style.appTypes[0]);
  });
});
