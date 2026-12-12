import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its palette rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const paletteFindings = (code, options) =>
  scanCss(code, options).filter((finding) => finding.label === "palette");

describe("the CSS gate maps hsl() to the colour it renders", () => {
  // rgb() was already converted back to a hex before judging, but hsl() was
  // not: the same tinted gray passed as `hsl(218 11% 65%)` while its hex twin
  // was rejected. A colour is the same colour in every functional spelling.
  it("reports a tinted gray written with space-syntax hsl()", () => {
    const findings = paletteFindings(".a { color: hsl(218 11% 65%); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("hsl(218 11% 65%)");
  });

  it("reports a hue written with comma-syntax hsl()", () => {
    const findings = paletteFindings(".a { background: hsl(330, 80%, 60%); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("hsl(330, 80%, 60%)");
  });

  it("reports a hue written with comma-syntax hsla() and alpha", () => {
    const findings = paletteFindings(".a { box-shadow: 0 0 8px hsla(330, 80%, 60%, 0.4); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("hsla(330, 80%, 60%, 0.4)");
  });

  it("accepts neutral grays and washes in either hsl syntax", () => {
    // Saturation 0 is the neutral ramp whatever the lightness, and the alpha
    // half is dropped exactly as it is for rgb() and 8-digit hex.
    expect(paletteFindings(".a { color: hsl(0 0% 9%); }")).toEqual([]);
    expect(paletteFindings(".a { color: hsla(0, 0%, 9%, 0.5); }")).toEqual([]);
    expect(paletteFindings(".a { color: hsl(0 0% 100% / 0.08); }")).toEqual([]);
    expect(paletteFindings(".a { color: hsl(0deg 0% 9%); }")).toEqual([]);
  });

  it("leaves a relative or variable hsl() to its variable", () => {
    // No literal channels to judge: the variable is declared (and checked)
    // where it is set, exactly like the rgb() relative-colour path.
    expect(paletteFindings(".a { color: hsl(var(--h) 50% 50%); }")).toEqual([]);
    expect(paletteFindings(".a { color: hsl(from var(--accent) h s l / 0.5); }")).toEqual([]);
  });
});

describe("the CSS gate fails closed on colour notations it cannot map", () => {
  // oklch/lab/color-mix have no reliable literal sRGB equivalent the gate can
  // compare against the palette. Passing them silently is the bug: a colour
  // the gate cannot judge must be an explicit finding, not an exemption.
  it.each([
    "oklch(0.7 0.2 150)",
    "oklab(0.7 0.1 -0.1)",
    "lab(60 40 30)",
    "lch(60 40 150)",
    "hwb(150 20% 10%)",
    "color(display-p3 1 0 0)",
    "color-mix(in oklab, #a7ffd4 50%, transparent)",
    "device-cmyk(0 0.8 0.8 0)",
  ])("reports %s instead of passing it silently", (value) => {
    const findings = paletteFindings(`.a { color: ${value}; }`);
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("cannot be judged");
  });

  it("does not mistake an unrelated identifier for a colour function", () => {
    // The lookbehind keeps `--my-color(` / `slab(` from reading as `color(` /
    // `lab(`; a rule that fires on legitimate code gets disabled, not obeyed.
    expect(paletteFindings(".a { --my-color: #171717; width: calc(100% - 4px); }")).toEqual([]);
    expect(paletteFindings(".a { background: linear-gradient(#171717, #262626); }")).toEqual([]);
  });

  it("keeps the generated offline Tailwind sheet exempt, like rgb()", () => {
    // tailwind_lite.css is generated from the installed Tailwind package; the
    // standard palette it ships is the product there, not VOO chrome.
    expect(
      paletteFindings(".a { color: oklch(0.7 0.2 150); }", { generated: true }),
    ).toEqual([]);
  });
});
