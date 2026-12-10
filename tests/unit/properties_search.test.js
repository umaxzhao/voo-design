import { describe, expect, it } from "vitest";
import { filterPropertySections, normalizePropertyQuery } from "../../src/canvas/components/editor_properties/properties_search.js";

const sections = [
  { key: "transform", title: "Transform", text: "X Y W H Rotation Shear" },
  { key: "appearance", title: "Appearance", text: "Opacity Blend mode" },
  { key: "stroke", title: "Stroke", text: "Stroke width Colour" },
];

describe("property search", () => {
  it("matches a field label inside a section, not only its title", () => {
    const result = filterPropertySections(sections, "opacity");
    expect(result.visible.map((section) => section.key)).toEqual(["appearance"]);
    expect([...result.hiddenKeys]).toEqual(["transform", "stroke"]);
    expect(result.empty).toBe(false);
  });
  it("is case and whitespace insensitive", () => {
    expect(normalizePropertyQuery("  OPACITY ")).toBe("opacity");
    expect(filterPropertySections(sections, "  OPACITY ").visible.map((section) => section.key)).toEqual(["appearance"]);
  });
  it("hides every group and reports an empty state when nothing matches", () => {
    const result = filterPropertySections(sections, "zzz");
    expect(result.visible).toEqual([]);
    expect([...result.hiddenKeys]).toEqual(["transform", "appearance", "stroke"]);
    expect(result.empty).toBe(true);
  });
  it("restores every section when the query is cleared", () => {
    filterPropertySections(sections, "zzz");
    const cleared = filterPropertySections(sections, "");
    expect(cleared.visible).toEqual(sections);
    expect(cleared.hiddenKeys.size).toBe(0);
    expect(cleared.empty).toBe(false);
  });
});
