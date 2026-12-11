import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path) => readFileSync(resolve(__dirname, "../..", path), "utf8");

describe("semantic state colours", () => {
  it("defines one value per meaning", () => {
    const css = read("src/canvas/ui_tokens.css");
    expect(css).toContain("--voo-error: #fb7185");
    expect(css).toContain("--voo-success: #b2ffd6");
    expect(css).toContain("--voo-warning: #fcd34d");
  });

  it("is consumed by the style gallery error", () => {
    expect(read("src/canvas/components/community_styles_gallery.jsx")).toContain("var(--voo-error)");
  });
});
