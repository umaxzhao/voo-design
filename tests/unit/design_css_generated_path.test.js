import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { isGeneratedStylesheet } = require("../../design/scan_css.cjs");

describe("generated Tailwind stylesheet exemption", () => {
  it("matches the generated sheet with POSIX or Windows separators", () => {
    expect(isGeneratedStylesheet("src/canvas/agent/html_pipeline/tailwind_lite.css")).toBe(true);
    expect(isGeneratedStylesheet("src\\canvas\\agent\\html_pipeline\\tailwind_lite.css")).toBe(true);
  });

  it("does not exempt other stylesheets", () => {
    expect(isGeneratedStylesheet("src/canvas/agent/html_pipeline/other.css")).toBe(false);
    expect(isGeneratedStylesheet("src/canvas/agent/html_pipeline/tailwind_lite.css.map")).toBe(false);
  });
});
