import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Same reasoning as the other gate tests: the gate is CommonJS, so load the
// exact linter `npm run lint:design` uses instead of building a second config.
const require = createRequire(import.meta.url);
const { createLinter, lintCode } = require("../../design/lint.cjs");

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const eslint = createLinter(ROOT);

const lint = (code) => lintCode(eslint, code, "src/synthetic.jsx");
const classString = (value) =>
  `export function A() { return <div className="${value}" />; }`;
const typeFindings = async (value) =>
  (await lint(classString(value))).filter((finding) => finding.label === "type");

describe("the design gate measures the type scale in rem as well as px", () => {
  // 1rem is 16px on the default root, so `text-[0.875rem]` is the same 14px
  // size as `text-[14px]` — and 14px is off the 9/10/11/12/15 scale. The class
  // rule only parsed a px token, so the identical size passed in rem.
  it("reports an off-scale size written in rem", async () => {
    const findings = await typeFindings("text-[0.875rem]");
    expect(findings).toHaveLength(1);
    expect(findings[0].messageId).toBe("typeArbitrary");
    expect(findings[0].message).toContain("0.875rem");
  });

  it("checks fractional sizes without a leading zero", async () => {
    const findings = await typeFindings("text-[.875rem]");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("text-[.875rem]");
    expect(await typeFindings("text-[.75rem]")).toEqual([]);
  });

  it.each(["14PX", ".875ReM"])("reports off-scale %s with its original spelling", async (value) => {
    const findings = await typeFindings(`text-[${value}]`);
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain(`text-[${value}]`);
  });

  it("ignores case only for units and converts mixed-case rem on the 16px root", async () => {
    expect(await typeFindings("text-[.75ReM] text-[12PX] TEXT-[14px]")).toEqual([]);
  });

  it("reads rem on the 16px root and accepts every on-scale step", async () => {
    for (const value of [
      "0.5625rem", // 9px
      "0.625rem", // 10px
      "0.6875rem", // 11px
      "0.75rem", // 12px
      "0.9375rem", // 15px
    ]) {
      expect(await typeFindings(`text-[${value}]`), value).toEqual([]);
    }
  });

  it("still reads px, the spelling the scale is written in", async () => {
    expect(await typeFindings("text-[14px]")).toHaveLength(1);
    expect(await typeFindings("text-[12px]")).toEqual([]);
  });

  it("leaves em alone, since it depends on the parent", async () => {
    // 1em is the parent's size, which the gate cannot know: judging it at the
    // 16px root would report a size the element may not have.
    expect(await typeFindings("text-[0.875em]")).toEqual([]);
  });

  it("does not read a colour or a variable as a size", async () => {
    expect(await typeFindings("text-[#a7ffd4]")).toEqual([]);
    expect(await typeFindings("text-[color:var(--voo-error)]")).toEqual([]);
  });
});
