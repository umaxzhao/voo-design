// Right-clicking inspector controls must not open the canvas object menu:
// the canvas contextmenu handler sits on an ancestor of the floating panels.
import { describe, expect, it } from "vitest";
import { CANVAS_CONTEXT_MENU_EXCLUSIONS, isCanvasContextMenuTarget } from "../../src/canvas/editor/canvas_context_target.js";

const targetIn = (selector) => ({
  closest(requested) {
    const match = requested.split(",").map((part) => part.trim()).includes(selector);
    return match ? { selector } : null;
  },
});

describe("canvas context menu target", () => {
  it("rejects controls inside the properties panel", () => {
    expect(isCanvasContextMenuTarget(targetIn("[data-testid=editor-properties-panel]"))).toBe(false);
  });

  it("rejects form fields and editable text", () => {
    for (const selector of ["input", "textarea", "[contenteditable]"]) {
      expect(isCanvasContextMenuTarget(targetIn(selector))).toBe(false);
    }
  });

  it("keeps the canvas menu for the canvas itself", () => {
    expect(isCanvasContextMenuTarget(targetIn("[data-testid=editor-page]"))).toBe(true);
    expect(isCanvasContextMenuTarget(null)).toBe(true);
  });

  it("excludes the panel subtrees by selector", () => {
    for (const selector of [
      "input",
      "[data-testid=editor-properties-panel]",
      "[data-testid=editor-layers-panel]",
      "[data-testid=page-switcher]",
      "[data-testid=agent-panel]",
      "[data-testid=editor-contextual-taskbar]",
    ]) {
      expect(CANVAS_CONTEXT_MENU_EXCLUSIONS).toContain(selector);
    }
  });

  it("rejects targets in every floating panel", () => {
    for (const selector of [
      "[data-testid=editor-layers-panel]",
      "[data-testid=page-switcher]",
      "[data-testid=agent-panel]",
      "[data-testid=editor-contextual-taskbar]",
    ]) {
      expect(isCanvasContextMenuTarget(targetIn(selector))).toBe(false);
    }
  });
});
