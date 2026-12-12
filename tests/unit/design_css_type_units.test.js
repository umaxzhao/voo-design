import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its type-scale rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const typeFindings = (code, options) =>
  scanCss(code, options).filter((finding) => finding.label === "type");

describe("the CSS gate measures the type scale in rem as well as px", () => {
  // 1rem is 16px on the default root, so `font-size: 0.875rem` is the same
  // 14px size as `font-size: 14px` — and 14px is off the 9/10/11/12/15 scale.
  // Only the px spelling was read, so the identical size passed in rem.
  it("reports an off-scale size written in rem", () => {
    const findings = typeFindings(".a { font-size: 0.875rem; }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("0.875rem");
  });

  it.each(["font-size: .875rem", "font: .875rem/1.4 sans-serif"])(
    "checks fractional sizes without a leading zero in %s",
    (declaration) => {
      const findings = typeFindings(`.a { ${declaration}; }`);
      expect(findings).toHaveLength(1);
      expect(findings[0].message).toContain(".875rem");
      expect(typeFindings(`.a { ${declaration.replace(".875", ".75")}; }`)).toEqual([]);
    },
  );

  it("reads rem on the 16px root and accepts every on-scale step", () => {
    expect(typeFindings(".a { font-size: 0.5625rem; }")).toEqual([]); // 9px
    expect(typeFindings(".a { font-size: 0.625rem; }")).toEqual([]); // 10px
    expect(typeFindings(".a { font-size: 0.6875rem; }")).toEqual([]); // 11px
    expect(typeFindings(".a { font-size: 0.75rem; }")).toEqual([]); // 12px
    expect(typeFindings(".a { font-size: 0.9375rem; }")).toEqual([]); // 15px
  });

  it("reads rem in the font shorthand too", () => {
    const findings = typeFindings('.a { font: 0.875rem/1.4 "Intel One Mono", monospace; }');
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("0.875rem");
    expect(typeFindings('.a { font: 12px/1.5 "Intel One Mono", monospace; }')).toEqual([]);
  });

  it("leaves relative em sizes alone, since they depend on the parent", () => {
    // 1em is the parent's size, which the scanner cannot know: judging it at
    // the 16px root would report a size the element may not have.
    expect(typeFindings(".a { font-size: 0.875em; }")).toEqual([]);
  });

  it("stands down on the generated Tailwind sheet, whose type scale is Tailwind's", () => {
    // tailwind_lite.css is generated from the installed Tailwind package so
    // agent-authored documents speak the standard utilities; `text-sm` there
    // is Tailwind's 0.875rem, not a VOO size to correct.
    expect(typeFindings(".a { font-size: 0.875rem; }", { generated: true })).toEqual([]);
    expect(typeFindings(".a { font-size: 0.875rem; }")).toHaveLength(1);
  });
});
