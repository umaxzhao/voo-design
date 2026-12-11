// The scale lock on a vector row is icon-only. It must clear the 24x24 minimum
// of WCAG 2.5.8 (target size) like the rest of the inspector's controls.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import VectorRow from "../../src/canvas/components/vector_row.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("vector row lock target", () => {
  it.each([
    ["locked", true],
    ["unlocked", false],
  ])("gives the %s lock at least 24x24", (_state, locked) => {
    const html = renderToStaticMarkup(
      <VectorRow
        testId="editor-instance-scale"
        label="Scale"
        fields={[]}
        lock={{ locked, onToggle: vi.fn(), label: "Lock scale" }}
      />,
    );
    const tag = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      button.includes('data-testid="editor-instance-scale-lock"'),
    );
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});
