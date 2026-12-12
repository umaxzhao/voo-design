import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its prelude rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const labels = (code) => scanCss(code).map((finding) => finding.label);

describe("the CSS gate reads at-rule preludes as conditions, not declarations", () => {
  // `@supports (font: 13px sans-serif)` asks whether the engine understands
  // the shorthand; it does not set a 13px font. Judging it as a declaration
  // reported the capability test itself, which is the gate firing on
  // legitimate code. Colours were already skipped there; the other checks
  // were not.
  it("does not judge the font shorthand in an @supports prelude", () => {
    expect(labels("@supports (font: 13px sans-serif) { .a { color: #fff; } }")).toEqual([]);
  });

  it("does not judge a radius shorthand in an @supports prelude", () => {
    expect(labels("@supports (border-radius: 10px 12px) { .a { color: #fff; } }")).toEqual([]);
  });

  it("does not judge inset shadows or accent-color in an @supports prelude", () => {
    expect(labels("@supports (box-shadow: inset 0 0 1px #000) { .a { color: #fff; } }")).toEqual([]);
    expect(labels("@supports (accent-color: #fff) { .a { color: #fff; } }")).toEqual([]);
  });

  it("still judges the same declarations when they are actually applied", () => {
    expect(labels(".a { font: 13px sans-serif; }")).toContain("type");
    expect(labels(".a { border-radius: 10px 12px; }")).toContain("radius");
    expect(labels(".a { box-shadow: inset 0 0 1px #000; }")).toContain("flat");
    expect(labels(".a { accent-color: #fff; }")).toContain("flat");
  });
});
