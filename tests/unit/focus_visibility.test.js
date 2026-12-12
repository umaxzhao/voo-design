import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Keyboard focus must stay visible on controls whose own paint is invisible:
 * the layers tree is a composite widget (aria-activedescendant) with no inner
 * tab stops, and the colour inputs are opacity-0 proxies drawn by their
 * swatch. Both need the focus ring on the element the user can see.
 */
const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("focus visibility", () => {
  it("keeps the layers tree frame when no row can show focus", () => {
    const css = source("src/index.css");
    // The tree normally shows focus on its active row, so the frame is
    // suppressed only once aria-activedescendant gives the row a target.
    expect(css).toMatch(/\[data-layers-list\]:focus-visible\[aria-activedescendant\]/);
    expect(css).not.toMatch(/\[data-layers-list\]:focus-visible\s*\{\s*outline: none/);
  });

  it("rings the background colour swatch when its hidden input is focused", () => {
    const section = source("src/canvas/components/editor_properties/background_section.jsx");
    expect(section).toMatch(/className="relative size-5 shrink-0 overflow-hidden rounded-full[^"]*focus-within:ring-2[^"]*focus-within:ring-\[#a7ffd4\]/);
  });

  it("rings the selection colour swatch when its hidden input is focused", () => {
    const section = source("src/canvas/components/editor_properties/selection_colors_section.jsx");
    expect(section).toMatch(/className=\{`relative h-3\.5 w-3\.5 shrink-0 overflow-hidden rounded-full[^`]*focus-within:ring-2[^`]*focus-within:ring-\[#a7ffd4\]/);
  });
});
