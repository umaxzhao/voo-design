if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

vi.mock("../../src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js", () => ({
  useMobileQuickbarPortal: () => null,
}));

vi.mock("../../src/canvas/components/editor_hooks/use_unlimited_svg_command.js", () => ({
  useUnlimitedSvgCommand: () => ({ run: vi.fn(), running: false }),
}));

import EditorContextualTaskBar, {
  nextRovingActionIndex,
  rovingActionElements,
} from "../../src/canvas/components/editor_contextual_taskbar.jsx";

const fakeButton = ({ menu = false, disabled = false, hidden = false, id = "x" } = {}) => ({
  dataset: { testid: id },
  disabled,
  closest: (selector) => (menu && selector === '[role="menu"]' ? {} : null),
  getAttribute: (name) => {
    if (name === "disabled") return disabled ? "" : null;
    if (name === "aria-hidden") return hidden ? "true" : null;
    return null;
  },
});

describe("action-row roving tabindex", () => {
  it.each([
    [5, 0, "ArrowRight", 1],
    [5, 4, "ArrowRight", 0],
    [5, 0, "ArrowLeft", 4],
    [5, 2, "ArrowLeft", 1],
    [5, 3, "Home", 0],
    [5, 1, "End", 4],
    [5, 1, "Enter", 1],
  ])("length %i current %i %s -> %i", (length, current, key, expected) => {
    expect(nextRovingActionIndex(length, current, key)).toBe(expected);
  });

  it("keeps menu items, disabled buttons and hidden buttons out of the row", () => {
    const face = fakeButton({ id: "face" });
    const menuItem = fakeButton({ menu: true, id: "menu" });
    const hidden = fakeButton({ hidden: true, id: "hidden" });
    const disabled = fakeButton({ disabled: true, id: "disabled" });
    const lane = { querySelectorAll: () => [face, menuItem, hidden, disabled] };
    expect(rovingActionElements(lane).map((item) => item.dataset.testid)).toEqual([
      "face",
    ]);
  });

  it("wires focus and arrow handling onto the action row", () => {
    const source = readFileSync(
      "src/canvas/components/editor_contextual_taskbar.jsx",
      "utf8",
    );
    expect(source).toContain("onFocusCapture={handleActionRowFocus}");
    expect(source).toContain("onKeyDown={handleActionRowKeyDown}");
    expect(source).toContain("nextRovingActionIndex(items.length, current, event.key)");
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar selected={{ id: "rect-1", kind: "rect" }} />,
    );
    expect(html).toContain('data-testid="editor-taskbar-shape-actions"');
    expect(html).toContain('role="toolbar"');
  });
});
