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

describe("the design gate checks class strings assigned after declaration", () => {
  // A component that computes its class list in a `let` and assigns branches
  // later is still UI. Only the initialiser was judged, so every later branch
  // escaped the palette/radius/type/flat checks entirely.
  it("reports an unregistered hex assigned to an existing class variable", async () => {
    const findings = await lint(
      'export function A() { let cls = "text-neutral-300"; cls = "text-[#fda4af]"; return <span className={cls} />; }',
    );
    expect(findings.map((finding) => finding.messageId)).toContain("hex");
  });

  it("keeps a sanctioned accent assigned the same way", async () => {
    const findings = await lint(
      'export function A() { let cls = "text-neutral-300"; cls = "text-[#a7ffd4]"; return <span className={cls} />; }',
    );
    expect(findings).toEqual([]);
  });
});
