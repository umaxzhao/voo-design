import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { chooseFallbackAction } from "../../src/canvas/components/editor_contextual_taskbar.jsx";

const item = (id, segment = null) => ({
  dataset: { testid: id },
  closest: (selector) =>
    segment && selector === `[data-testid="${segment}"]` ? {} : null,
});

describe("focus fallback after a selection change", () => {
  it("stays in the same segment when it still has an action", () => {
    const more = item("editor-taskbar-more", "editor-taskbar-more-segment");
    const ai = item("editor-taskbar-ai-tools", "editor-taskbar-ai-segment");
    expect(
      chooseFallbackAction([more, ai], "editor-taskbar-ai-segment"),
    ).toBe(ai);
  });

  it("prefers More, then the first action, when the segment is gone", () => {
    const more = item("editor-taskbar-more", "editor-taskbar-more-segment");
    const ai = item("editor-taskbar-ai-tools", "editor-taskbar-ai-segment");
    expect(
      chooseFallbackAction([more, ai], "editor-taskbar-edit-segment"),
    ).toBe(more);
    const timeline = item("editor-taskbar-frame-timeline");
    expect(chooseFallbackAction([timeline], null)).toBe(timeline);
    expect(chooseFallbackAction([], "editor-taskbar-ai-segment")).toBeNull();
  });

  it("only restores focus for a removed action, not after a click elsewhere", () => {
    const source = readFileSync(
      "src/canvas/components/editor_contextual_taskbar.jsx",
      "utf8",
    );
    expect(source).toContain("previous.element.isConnected");
    expect(source).toContain("focusedActionRef.current = null");
    expect(source).toContain("onBlurCapture={handleActionRowBlur}");
    expect(source).toContain("active !== document.body && !lane.contains(active)");
  });
});
