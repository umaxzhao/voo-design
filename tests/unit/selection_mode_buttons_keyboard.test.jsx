// The selection mode picker is a radiogroup, so the APG radio pattern
// applies: one radio is a Tab stop (roving tabindex) and the arrow keys move
// selection and focus, wrapping at the ends. Before this test every radio was
// a Tab stop and no arrow key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The real translate function, minus the hook, so the component can be called
// directly and its key handler inspected without a DOM.
vi.mock("../../src/canvas/use_i18n.js", async () => {
  const { t } = await import("../../src/shared/i18n.js");
  return { useI18n: () => ({ t }) };
});

import SelectionModeButtons from "../../src/canvas/components/editor_properties/selection_mode_buttons.jsx";

const MODES = ["replace", "union", "subtract", "intersect"];

const radioTags = (html) => html.match(/<button\b[^>]*role="radio"[^>]*>/g) ?? [];

function findByRole(node, role) {
  if (!node || typeof node !== "object") return null;
  if (node.props?.role === role) return node;
  return (
    React.Children.toArray(node.props?.children)
      .map((child) => findByRole(child, role))
      .find(Boolean) ?? null
  );
}

const press = (key, overrides = {}) => {
  const onSelectionMode = vi.fn();
  const tree = SelectionModeButtons({ onSelectionMode, ...overrides });
  const group = findByRole(tree, "radiogroup");
  const focuses = MODES.map(() => vi.fn());
  group.props.onKeyDown?.({
    key,
    preventDefault: vi.fn(),
    currentTarget: {
      querySelectorAll: () => focuses.map((focus) => ({ focus })),
    },
  });
  return { onSelectionMode, focuses };
};

describe("selection mode buttons keyboard", () => {
  it("keeps a single roving tab stop on the selected radio", () => {
    const tags = radioTags(
      renderToStaticMarkup(<SelectionModeButtons selectionMode="subtract" />),
    );
    expect(tags).toHaveLength(4);
    const tabbable = tags.filter((tag) => tag.includes('tabindex="0"'));
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toContain('aria-checked="true"');
    expect(tags.filter((tag) => tag.includes('tabindex="-1"'))).toHaveLength(3);
  });

  it.each([
    ["ArrowRight", "union", 1],
    ["ArrowDown", "union", 1],
    ["ArrowLeft", "intersect", 3],
    ["ArrowUp", "intersect", 3],
  ])("moves and focuses on %s", (key, expected, focusIndex) => {
    const { onSelectionMode, focuses } = press(key);
    expect(onSelectionMode).toHaveBeenCalledWith(expected);
    expect(focuses[focusIndex]).toHaveBeenCalledOnce();
  });

  it("wraps at the ends", () => {
    expect(press("ArrowRight", { selectionMode: "intersect" }).onSelectionMode)
      .toHaveBeenCalledWith("replace");
    expect(press("ArrowLeft", { selectionMode: "replace" }).onSelectionMode)
      .toHaveBeenCalledWith("intersect");
  });

  it("ignores non-navigation keys", () => {
    const { onSelectionMode } = press("Enter");
    expect(onSelectionMode).not.toHaveBeenCalled();
  });
});
