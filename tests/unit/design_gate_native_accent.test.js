import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The gate itself is CommonJS (eslint config, the rule file and tailwind.config
// all require it), so the test loads the same linter `npm run lint:design` uses
// rather than building a second configuration that could disagree with it.
const require = createRequire(import.meta.url);
const { createLinter, lintCode } = require("../../design/lint.cjs");

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const eslint = createLinter(ROOT);

const lint = (className) =>
  lintCode(eslint, `export const A = () => <input className="${className}" />;`, "src/synthetic.jsx");

describe("the design gate sees the native accent-color utility", () => {
  // Design.md §2/§5: native accent-color is banned, use .flat-range /
  // .flat-check. In JSX the property is spelled `accent-<colour>`, so matching
  // the literal string "accent-color" (as the rule does for CSS) never fires.
  it.each(["accent-white", "accent-[#a7ffd4]", "accent-emerald-400"])(
    "reports %s as skeuomorphic",
    async (className) => {
      const findings = await lint(className);
      expect(findings.map((finding) => finding.label)).toContain("flat");
    },
  );

  it("keeps the accent colour family usable as text and fill", async () => {
    expect(await lint("text-accent-purple")).toEqual([]);
    expect(await lint("fill-accent-mint stroke-accent-mint")).toEqual([]);
  });
});
