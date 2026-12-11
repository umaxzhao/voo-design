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

  it("keeps a disabled trigger reachable through a focusable group", () => {
    const child = <button disabled aria-label="Delete layer">Delete</button>;
    const trigger = withTooltipDescription(child, null, "Delete layer");
    expect(trigger.type).toBe("span");
    expect(trigger.props.tabIndex).toBe(0);
    expect(trigger.props.role).toBe("group");
    expect(trigger.props["aria-label"]).toBe("Delete layer");
    expect(trigger.props["aria-describedby"]).toBeUndefined();
    expect(trigger.props.children).toBe(child);

    // The same sentence is not repeated as both name and description...
    expect(
      withTooltipDescription(child, "tip-3", "Delete layer").props["aria-describedby"],
    ).toBeUndefined();
    // ...but a distinct reason is still linked once the tooltip opens.
    expect(
      withTooltipDescription(child, "tip-3", "Layer is locked").props["aria-describedby"],
    ).toBe("tip-3");
  });

  it("leaves aria-disabled triggers and suppressed tooltips unwrapped", () => {
    const ariaDisabled = <button aria-disabled="true">Trigger</button>;
    expect(withTooltipDescription(ariaDisabled, "tip-4").type).toBe("button");
    const disabled = <button disabled>Trigger</button>;
    expect(withTooltipDescription(disabled, "tip-5", "Tip", false).type).toBe("button");
  });
});
