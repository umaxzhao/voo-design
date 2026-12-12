import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The CSS gate is CommonJS; load the exact scanner `npm run lint:design`
// uses instead of rebuilding its radius rules here.
const require = createRequire(import.meta.url);
const { scanCss } = require("../../design/scan_css.cjs");

const radiusFindings = (code, options) =>
  scanCss(code, options).filter((finding) => finding.label === "radius");

describe("the CSS gate measures the radius ladder in rem as well as px", () => {
  // 1rem is 16px on the default root, so `border-radius: 1.25rem` is the same
  // 20px corner as `border-radius: 20px` — and 20px is off the 6/8/12/16/24
  // ladder. Only the px spelling was read, so the identical corner passed by
  // being written in rem.
  it("checks fractional radii without a leading zero", () => {
    const findings = radiusFindings(".a { border-radius: .5rem .625rem; }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain(".625rem");
  });

  it("reports an off-ladder radius written in rem", () => {
    const findings = radiusFindings(".a { border-radius: 1.25rem; }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("1.25rem");
  });

  it("reads rem on the 16px root and accepts every on-ladder step", () => {
    expect(radiusFindings(".a { border-radius: 0.375rem; }")).toEqual([]); // 6px
    expect(radiusFindings(".a { border-radius: 0.5rem; }")).toEqual([]); // 8px
    expect(radiusFindings(".a { border-radius: 0.75rem; }")).toEqual([]); // 12px
    expect(radiusFindings(".a { border-radius: 1rem; }")).toEqual([]); // 16px
    expect(radiusFindings(".a { border-radius: 1.5rem; }")).toEqual([]); // 24px
  });

  it("checks px and rem case-insensitively and preserves the reported spelling", () => {
    const findings = radiusFindings(".a { border-radius: 10PX .625ReM .5REM 999PX; }");
    expect(findings).toHaveLength(2);
    expect(findings[0].message).toContain("10PX");
    expect(findings[1].message).toContain(".625ReM");
    expect(radiusFindings(".flat-check { border-radius: 3Px; }")).toEqual([]);
  });

  it("judges each corner of a shorthand", () => {
    const findings = radiusFindings(".a { border-radius: 1rem 1.25rem 0 0; }");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("1.25rem");
  });

  it("still reads px and leaves the capsule idioms alone", () => {
    expect(radiusFindings(".a { border-radius: 10px; }")).toHaveLength(1);
    expect(radiusFindings(".a { border-radius: 999px; }")).toEqual([]);
    expect(radiusFindings(".a { border-radius: 50%; }")).toEqual([]);
  });

  it("stands down on the generated Tailwind sheet, whose radius ladder is Tailwind's", () => {
    // tailwind_lite.css is generated from the installed Tailwind package so
    // agent-authored documents speak the standard utilities; `rounded` there
    // is Tailwind's 0.25rem, not a VOO corner to correct.
    expect(radiusFindings(".a { border-radius: 0.25rem; }", { generated: true })).toEqual([]);
    expect(radiusFindings(".a { border-radius: 0.25rem; }")).toHaveLength(1);
  });
});
