// The little chevron under each toolbar family button is the mouse target that
// opens the tool menu. It was a 12x12 button, below the 24x24 minimum of WCAG
// 2.5.8, while the rest of the toolbar already meets it.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

import EditorSelectMenu from "../../src/canvas/components/editor_select_menu.jsx";
import { TOOL } from "../../src/canvas/editor/editor_constants.js";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("toolbar menu chevron target", () => {
  it("gives the Select chevron at least 24x24", () => {
    const html = renderToStaticMarkup(
      <EditorSelectMenu tool={TOOL.SELECT} onTool={vi.fn()} />,
    );
    const tag = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      button.includes('data-testid="editor-select-menu-trigger"'),
    );
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});
