// The inactive-canvas rows in the layers tree are dense, but the group
// disclosure is still an icon-only button and has to clear the 24x24 minimum
// of WCAG 2.5.8 (target size) that the rest of the tree's controls meet.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EditorCanvasInactiveLayers from "../../src/canvas/components/editor_canvas_inactive_layers.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Finds the opening tag of the button carrying the given aria-label. */
function findButtonTag(html, label) {
  const tags = html.match(/<button\b[^>]*>/g) ?? [];
  return tags.find((tag) => (tag.match(/aria-label="([^"]*)"/)?.[1] ?? "") === label);
}

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

const renderTree = () =>
  renderToStaticMarkup(
    <EditorCanvasInactiveLayers
      canvasId="canvas-1"
      nodes={[
        { id: "group", kind: "group", name: "Group" },
        { id: "child", kind: "rect", name: "Child", parentId: "group" },
      ]}
      selectedIds={[]}
      onSelectCanvasLayer={vi.fn()}
      t={(key) => key}
    />,
  );

describe("inactive canvas layer targets", () => {
  it.each([
    ["editor.layer.collapseGroup", "collapse the expanded group"],
    ["editor.layer.expandGroup", "expand the collapsed group"],
  ])("gives the %s disclosure at least 24x24", (label) => {
    const html = label === "editor.layer.expandGroup"
      ? renderToStaticMarkup(
          <EditorCanvasInactiveLayers
            canvasId="canvas-1"
            nodes={[
              { id: "group", kind: "group", name: "Group" },
              { id: "child", kind: "rect", name: "Child", parentId: "group" },
            ]}
            selectedIds={[]}
            onSelectCanvasLayer={vi.fn()}
            collapsedGroupIds={["group"]}
            t={(key) => key}
          />,
        )
      : renderTree();
    const tag = findButtonTag(html, label);
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});
