import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// One meaning, one token: error is rose, success is the registered mint,
// warning is amber, neutral is the ramp. Update this test and the tokens
// together, never a single call site.
const css = readFileSync(resolve(__dirname, "../../src/canvas/ui_tokens.css"), "utf8");
const badge = readFileSync(resolve(__dirname, "../../src/canvas/components/ui/badge.jsx"), "utf8");

describe("semantic colours", () => {
  it("maps error to rose in both the badge variants and the tokens", () => {
    expect(css).toContain("--voo-error: #fb7185");
    expect(badge).toContain('error: "bg-rose-500/10 text-rose-400"');
  });

  it("maps warning to amber in both places", () => {
    expect(css).toContain("--voo-warning: #fcd34d");
    expect(badge).toContain('warning: "bg-amber-500/10 text-amber-400"');
  });

  it("keeps success on the registered mint, not emerald", () => {
    expect(css).toContain("--voo-success: #a7ffd4");
    expect(badge).toContain('success: "bg-[#a7ffd4]/10 text-[#a7ffd4]"');
    expect(badge).not.toContain("emerald");
  });
});
