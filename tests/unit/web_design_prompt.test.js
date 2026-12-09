import { describe, expect, it } from "vitest";
import {
  WEB_DESIGN_CONTEXT_LIMIT,
  buildWebDesignPrompt,
} from "../../src/canvas/agent/web_design_prompt.js";

describe("buildWebDesignPrompt", () => {
  it("passes the first prompt through unchanged", () => {
    expect(buildWebDesignPrompt("做一个票务首页")).toBe("做一个票务首页");
  });

  it("adds the current HTML and the requested change for a revision", () => {
    const prompt = buildWebDesignPrompt("把主色改成紫色", "<main>old</main>");
    expect(prompt).toContain("<current-design>\n<main>old</main>\n</current-design>");
    expect(prompt).toContain("Requested change:\n把主色改成紫色");
  });

  it("bounds a large previous design", () => {
    const prompt = buildWebDesignPrompt("改一下", "x".repeat(WEB_DESIGN_CONTEXT_LIMIT + 500));
    expect(prompt).toContain("x".repeat(WEB_DESIGN_CONTEXT_LIMIT));
    expect(prompt).not.toContain("x".repeat(WEB_DESIGN_CONTEXT_LIMIT + 1));
  });
});
