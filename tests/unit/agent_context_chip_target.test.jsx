// The detach X on an attached context chip is the only way to remove the
// context from the composer, but it was a 20x20 button with no visible
// keyboard focus, below the 24x24 minimum of WCAG 2.5.8 that the neighbouring
// agent controls meet.
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import AgentContextChip from "../../src/canvas/components/agent-panel/agent_context_chip.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("agent context chip detach target", () => {
  it("gives the detach X at least 24x24 with a focus ring", () => {
    const html = renderToStaticMarkup(
      <AgentContextChip
        context={{ kind: "rect", name: "Card", selection: [{ nodeId: "rect-1", kind: "rect", name: "Card" }] }}
        onDetach={() => {}}
        t={(key) => key}
      />,
    );
    const tag = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      button.includes('data-testid="agent-context-detach"'),
    );
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(tag).toContain("focus-visible:ring-1");
  });
});
