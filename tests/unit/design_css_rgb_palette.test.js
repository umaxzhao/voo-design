import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its palette rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const paletteFindings = (code, options) =>
  scanCss(code, options).filter((finding) => finding.label === "palette");

describe("the CSS gate reads functional rgb() colours", () => {
  // The palette scan only recognised hex, so the same tinted gray written as
  // rgb(156 163 175) passed while #9ca3af was reported. A colour is the same
  // colour in either spelling: `rgb(178 255 214)` is the retired #b2ffd6 mint
  // that tokens.cjs collapsed into #a7ffd4, yet it survived in stylesheets
  // because no rule ever converted it back to a hex to compare.
  it("reports a tinted gray written with rgb()", () => {
    const findings = paletteFindings(".a { color: rgb(156 163 175); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("rgb(156 163 175)");
  });

  it("reports a legacy mint written with rgba()", () => {
    const findings = paletteFindings(".a { box-shadow: 0 0 22px rgba(178, 255, 214, 0.45); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("rgba(178, 255, 214, 0.45)");
  });

  it("reports a hue written with rgb()", () => {
    const findings = paletteFindings(".a { background: rgba(217, 70, 239, 0.22); }");
    expect(findings).toHaveLength(1);
  });

  it("accepts the registered accents and neutral washes in rgb() form", () => {
    expect(paletteFindings(".a { box-shadow: 0 0 22px rgba(167, 255, 212, 0.45); }")).toEqual([]);
    expect(paletteFindings(".a { background: rgb(255 255 255 / 0.08); }")).toEqual([]);
    expect(paletteFindings(".a { border: 1px solid rgb(23 23 23); }")).toEqual([]);
    expect(paletteFindings(".a { color: rgb(13 118 71); }")).toEqual([]);
  });

  it("leaves the relative-colour syntax to its variable", () => {
    // `rgb(from var(--port-colour) …)` has no literal channels to judge; the
    // variable it derives from is declared (and checked) where it is set.
    expect(
      paletteFindings(".a { box-shadow: 0 0 0 3px rgb(from var(--port-colour) r g b / 0.35); }"),
    ).toEqual([]);
  });

  it("skips the generated offline Tailwind sheet, which speaks the full Tailwind palette", () => {
    // tailwind_lite.css is generated from the installed Tailwind package so
    // agent-authored documents can use the standard palette; it is not VOO
    // chrome and its gray/blue scales are the product it ships.
    expect(
      paletteFindings(".a { color: rgb(59 130 246 / 0.5); }", { generated: true }),
    ).toEqual([]);
    expect(paletteFindings(".a { color: rgb(59 130 246 / 0.5); }")).toHaveLength(1);
  });
});
