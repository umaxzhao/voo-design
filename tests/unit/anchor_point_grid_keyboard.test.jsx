// The 3x3 reference-point selector is a radiogroup, so the APG radio pattern
// applies: one radio is a Tab stop (roving tabindex) and the arrow keys move
// selection and focus. Because the options are laid out as a grid, the arrows
// move spatially (row/column, wrapping at the edges) instead of walking the
// flat list, and Home/End jump to the first/last corner. Before this test all
// nine radios were Tab stops and no arrow key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import AnchorPointGrid from "../../src/canvas/components/editor_properties/transform_anchor_grid.jsx";
import { ANCHOR_KEYS } from "../../src/canvas/editor/scene_geometry_anchors.js";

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

const props = (overrides = {}) => ({
  value: "center",
  onChange: () => {},
  label: "Anchor",
  ...overrides,
});

const press = (key, overrides = {}) => {
  const onChange = vi.fn();
  const tree = AnchorPointGrid(props({ onChange, ...overrides }));
  const group = findByRole(tree, "radiogroup");
  const focuses = ANCHOR_KEYS.map(() => vi.fn());
  group.props.onKeyDown?.({
    key,
    preventDefault: vi.fn(),
    currentTarget: {
      querySelectorAll: () => focuses.map((focus) => ({ focus })),
    },
  });
  return { onChange, focuses };
};

describe("anchor point grid keyboard", () => {
  it("keeps a single roving tab stop on the selected radio", () => {
    const tags = radioTags(
      renderToStaticMarkup(<AnchorPointGrid {...props({ value: "center" })} />),
    );
    expect(tags).toHaveLength(9);
    const tabbable = tags.filter((tag) => tag.includes('tabindex="0"'));
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toContain('aria-checked="true"');
    expect(tabbable[0]).toContain('aria-label="Anchor center"');
    expect(tags.filter((tag) => tag.includes('tabindex="-1"'))).toHaveLength(8);
  });

  it.each([
    ["ArrowRight", "e", 5],
    ["ArrowLeft", "w", 3],
    ["ArrowDown", "s", 7],
    ["ArrowUp", "n", 1],
    ["Home", "nw", 0],
    ["End", "se", 8],
  ])("moves spatially and focuses on %s", (key, expected, focusIndex) => {
    const { onChange, focuses } = press(key);
    expect(onChange).toHaveBeenCalledWith(expected);
    expect(focuses[focusIndex]).toHaveBeenCalledOnce();
  });

  it("wraps at the grid edges", () => {
    expect(press("ArrowRight", { value: "se" }).onChange).toHaveBeenCalledWith("sw");
    expect(press("ArrowLeft", { value: "sw" }).onChange).toHaveBeenCalledWith("se");
    expect(press("ArrowDown", { value: "se" }).onChange).toHaveBeenCalledWith("ne");
    expect(press("ArrowUp", { value: "ne" }).onChange).toHaveBeenCalledWith("se");
  });

  it("ignores non-navigation keys", () => {
    const { onChange } = press("Enter");
    expect(onChange).not.toHaveBeenCalled();
  });
});
