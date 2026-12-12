import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its palette rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const paletteFindings = (code, options) =>
  scanCss(code, options).filter((finding) => finding.label === "palette");

describe("the CSS gate judges colours written as CSS names", () => {
  // A named colour is a colour. `red` is #ff0000 and `linen` is a tinted
  // gray, yet the gate read only hex and functional notation, so both sailed
  // through while their hex twins were rejected.
  it("reports an off-palette hue written by name", () => {
    const findings = paletteFindings(".a { color: red; }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("`red`");
    expect(findings[0].message).toContain("#ff0000");
  });

  it("reports a tinted named gray as tinted, not as a hue", () => {
    // linen is #faf0e6: a 20-point channel spread, exactly the tinted gray
    // the neutral ramp forbids.
    const findings = paletteFindings(".a { background: linen; }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("tinted");
  });

  it("matches a name whatever its case", () => {
    expect(paletteFindings(".a { color: RED; }")).toHaveLength(1);
    expect(paletteFindings(".a { color: RebeccaPurple; }")).toHaveLength(1);
  });

  it("accepts the named neutrals and the colour keywords", () => {
    // white/black are the neutral ramp; transparent, currentColor and the
    // cascade keywords are not colours the palette can judge.
    expect(paletteFindings(".a { color: white; background: black; }")).toEqual([]);
    expect(
      paletteFindings(
        ".a { color: transparent; border-color: currentColor; fill: inherit; stroke: none; }",
      ),
    ).toEqual([]);
  });

  it("leaves a variable named after a colour alone", () => {
    // `--red` is an identifier, not the colour: the lookbehind keeps the
    // hyphenated custom-property name from reading as a named colour.
    expect(paletteFindings(".a { color: var(--red); background: var(--color-white); }")).toEqual(
      [],
    );
  });

  it("does not mistake a function, a url or a font name for a colour", () => {
    // tan() is a math function, red.png is a path, and "Red Hat Display" is a
    // family. A rule that fires on these gets disabled instead of obeyed.
    expect(
      paletteFindings(
        '.a { width: calc(tan(45deg) * 10px); background-image: url(/img/red.png); font-family: "Red Hat Display"; }',
      ),
    ).toEqual([]);
  });

  it("keeps at-rule preludes exempt, like the functional path", () => {
    // A feature query is a capability test, not a declaration.
    expect(paletteFindings("@supports (color: red) { .a { color: #ffffff; } }")).toEqual([]);
  });

  it("keeps the generated offline Tailwind sheet exempt, like rgb() and hsl()", () => {
    expect(paletteFindings(".a { color: red; }", { generated: true })).toEqual([]);
  });
});
