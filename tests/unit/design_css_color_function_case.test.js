import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its palette rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const paletteFindings = (code, options) =>
  scanCss(code, options).filter((finding) => finding.label === "palette");

describe("the CSS gate judges colour functions whatever their case", () => {
  // CSS function names are ASCII case-insensitive: `RGB(255 0 0)` is the same
  // colour as `rgb(255 0 0)`. The gate matched them case-sensitively, so the
  // palette check could be sidestepped by capitalising the function name.
  it("reports an off-palette colour written as RGB()", () => {
    const findings = paletteFindings(".a { color: RGB(255 0 0); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("RGB(255 0 0)");
  });

  it("reports a tinted gray written as Hsl()", () => {
    const findings = paletteFindings(".a { color: Hsl(218 11% 65%); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("tinted");
  });

  it("reports an unmappable notation written as Oklch() instead of passing it", () => {
    // The fail-closed rule is the point of the unjudgeable path: a notation the
    // gate cannot read must be a finding, and its capitalised spelling is the
    // same notation.
    const findings = paletteFindings(".a { color: Oklch(0.7 0.2 150); }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("cannot be judged");
  });

  it.each(["Oklab(0.7 0.1 -0.1)", "Color-Mix(in srgb, #171717, #262626)", "HWB(150 20% 10%)"])(
    "reports %s instead of passing it silently",
    (value) => {
      expect(paletteFindings(`.a { color: ${value}; }`)).toHaveLength(1);
    },
  );

  it("accepts neutral grays written in capitals", () => {
    expect(paletteFindings(".a { color: RGB(23 23 23); }")).toEqual([]);
    expect(paletteFindings(".a { color: HSL(0 0% 9%); }")).toEqual([]);
  });

  it("still leaves identifiers that merely end in a colour name alone", () => {
    // The case-insensitive match must not turn `--my-color(` or `slab(` into
    // `color(` / `lab(`: the lookbehind is what keeps the rule off real code.
    expect(paletteFindings(".a { --my-color: #171717; width: calc(100% - 4px); }")).toEqual([]);
    expect(paletteFindings(".a { --my-Color: #171717; }")).toEqual([]);
  });
});
