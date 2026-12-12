// The material graph's per-node remove action is an icon-only button in the
// inspector. It was 24x20, below the 24x24 minimum of WCAG 2.5.8 (target size)
// that the rest of the properties panel already meets.
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import MaterialGraphEditor, {
  DEFAULT_MATERIAL_GRAPH,
} from "../../src/canvas/components/editor_properties/material_graph_editor.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (w-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("material graph node target", () => {
  it("gives the remove action at least 24x24", () => {
    const html = renderToStaticMarkup(
      <MaterialGraphEditor graph={DEFAULT_MATERIAL_GRAPH} onChange={() => {}} />,
    );
    const tag = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      /aria-label="[^"]*tint"/.test(button),
    );
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});
