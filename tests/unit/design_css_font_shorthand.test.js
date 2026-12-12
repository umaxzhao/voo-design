import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its type-scale rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const typeFindings = (code, options) =>
  scanCss(code, options).filter((finding) => finding.label === "type");

describe("the CSS gate judges the font shorthand as the size it sets", () => {
  // `font: 13px/1.4 sans-serif` sets font-size exactly as `font-size: 13px`
  // does, but the scanner only read the longhand: the same off-scale size was
  // rejected in one spelling and invisible in the other.
  it("reports an off-scale size written in the font shorthand", () => {
    const findings = typeFindings('.a { font: 13px/1.4 "Intel One Mono", monospace; }');
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("font: 13px");
  });

  it("reads the size after the style and weight keywords", () => {
    const findings = typeFindings(".a { font: italic 700 14px Georgia, serif; }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("14px");
  });

  it("accepts a shorthand whose size is on the scale", () => {
    expect(typeFindings('.a { font: 12px/1.5 "Intel One Mono", monospace; }')).toEqual([]);
    expect(typeFindings(".a { font: 500 11px system-ui; }")).toEqual([]);
  });

  it("leaves a shorthand with no size alone", () => {
    // `font: inherit` / `font: caption` carry no size to judge.
    expect(typeFindings(".a { font: inherit; }")).toEqual([]);
    expect(typeFindings(".a { font: caption; }")).toEqual([]);
  });

  it("does not read the family or line-height as a size", () => {
    // The px right after the slash is a line-height, and a family may contain
    // a number: only the size component before `/` is a font size.
    expect(typeFindings(".a { font: 12px/16px sans-serif; }")).toEqual([]);
    expect(typeFindings(".a { font: 12px/1.4 'Font 13px'; }")).toEqual([]);
  });
});
