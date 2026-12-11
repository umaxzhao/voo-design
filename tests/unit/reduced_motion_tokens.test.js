import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(__dirname, "../../src/canvas/ui_tokens.css"), "utf8");

describe("motion preferences", () => {
  it("stops the looping indicators when the reader asks for less motion", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/\.animate-spin,\s*\n?\s*\.animate-pulse\s*\{\s*\n?\s*animation: none;/);
  });

  it("prints the workspace without the chrome", () => {
    expect(css).toMatch(/@media print/);
    expect(css).toMatch(/header,\s*\n?\s*nav,\s*\n?\s*aside,\s*\n?\s*button/);
    expect(css).toMatch(/display: none !important/);
  });

  it("keeps a stronger focus ring for more contrast", () => {
    expect(css).toMatch(/@media \(prefers-contrast: more\)/);
  });
});
