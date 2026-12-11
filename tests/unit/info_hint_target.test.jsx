// The "?" beside a panel title is the only thing that reveals the explanation,
// but it was a 14x14 button, below the 24x24 minimum of WCAG 2.5.8 that the
// rest of the properties panel already meets.
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import InfoHint from "../../src/canvas/components/info_hint.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("info hint target", () => {
  it("gives the ? trigger at least 24x24", () => {
    const html = renderToStaticMarkup(
      <InfoHint text="Explains the control" label="Title" />,
    );
    const tag = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      button.includes('aria-label="Explains the control"'),
    );
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});
