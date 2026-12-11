import { describe, expect, it } from "vitest";
import { isDesignTemplate } from "../../src/canvas/components/community_templates_view.jsx";

describe("community template classification", () => {
  it("keeps API inspiration images in the design feed", () => {
    // Shape returned by /api/v1/templates: no kind/type, but mediaType image.
    expect(
      isDesignTemplate({
        id: "voo-mobile-study-margin-school",
        mediaType: "image",
        preview: "https://voo.run/editor/community-inspiration/margin-school/preview.webp",
        body: { en: "Design a mobile course app" },
      }),
    ).toBe(true);
  });

  it("still separates prompts and explicitly typed designs", () => {
    expect(isDesignTemplate({ id: "prompt", body: { en: "Write a haiku" } })).toBe(false);
    expect(isDesignTemplate({ id: "typed", kind: "design" })).toBe(true);
    expect(isDesignTemplate({ id: "doc", document: { nodes: [] } })).toBe(true);
    expect(isDesignTemplate({ id: "creator", createDoc: () => ({}) })).toBe(true);
  });
});
