import React from "react";
import { describe, expect, it } from "vitest";
import { withTooltipDescription } from "../../src/canvas/components/editor_tooltip.jsx";

describe("tooltip description", () => {
  it("moves the description onto the focusable child and keeps an existing one", () => {
    const child = <button aria-describedby="existing">Trigger</button>;
    expect(withTooltipDescription(child, "tip-1").props["aria-describedby"]).toBe(
      "existing tip-1",
    );
    expect(
      withTooltipDescription(<button>Trigger</button>, "tip-2").props["aria-describedby"],
    ).toBe("tip-2");
  });

  it("is a no-op while the tooltip is hidden", () => {
    const child = <button>Trigger</button>;
    expect(withTooltipDescription(child, null)).toBe(child);
  });
});
