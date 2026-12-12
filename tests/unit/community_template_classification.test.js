import { describe, expect, it } from "vitest";
import {
  isDesignTemplate,
  onlineTemplatesForTab,
} from "../../src/canvas/components/community_templates_view.jsx";

describe("community template classification", () => {
  it("includes image prompts in inspiration while retaining text-only prompts separately", () => {
    const items = [{ id: "photo", kind: "prompt", preview: "a.webp", body: "studio light" },
      { id: "text", kind: "prompt", body: "haiku" }];
    expect(onlineTemplatesForTab("templates", items)).toEqual([items[0]]);
    expect(onlineTemplatesForTab("prompts", items)).toEqual([items[1]]);
  });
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

  it.each([
    ["templates", 24],
    ["prompts", 0],
    ["styles", 0],
    ["skills", 0],
    ["discussions", 0],
  ])("%s tab renders %i of the 24 API inspiration items", (tab, expected) => {
    const apiItems = Array.from({ length: 24 }, (_, index) => ({
      id: `api-image-${index}`,
      mediaType: "image",
      preview: `https://voo.run/v1/template-images/api-image-${index}`,
      body: { en: "Design a screen" },
    }));
    expect(onlineTemplatesForTab(tab, apiItems)).toHaveLength(expected);
  });

  it("still separates prompts and explicitly typed designs", () => {
    expect(isDesignTemplate({ id: "prompt", body: { en: "Write a haiku" } })).toBe(false);
    expect(isDesignTemplate({ id: "typed", kind: "design" })).toBe(true);
    expect(isDesignTemplate({ id: "doc", document: { nodes: [] } })).toBe(true);
    expect(isDesignTemplate({ id: "creator", createDoc: () => ({}) })).toBe(true);
  });
});
