import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import EditorLayers from "../../src/canvas/components/editor_layers.jsx";

vi.mock("../../src/canvas/components/use_layer_drag.js", () => ({
  default: () => ({ overId: null, dragId: null, slot: null, beginRowDrag: vi.fn() }),
}));

function renderLayers(objects) {
  return renderToStaticMarkup(createElement(EditorLayers, {
    objects,
    selectedIds: [],
    onSelect: vi.fn(),
    onToggleSelect: vi.fn(),
    onToggle: vi.fn(),
    onRemove: vi.fn(),
  }));
}

/** The styled row is the first div inside the accessible layer option. */
function rowStyle(html, id) {
  return html.match(new RegExp(`id="layer-row-${id}"[^>]*><div[^>]*style="([^"]*)"`))?.[1] ?? "";
}

describe("layer row indentation", () => {
  it("keeps a root layer flush with the panel edge", () => {
    const html = renderLayers([{ id: "root", kind: "rect", name: "Image" }]);

    expect(rowStyle(html, "root")).toContain("padding-left:0");
  });

  it("indents a nested layer by one small step and draws its hierarchy guide", () => {
    const html = renderLayers([
      { id: "root", kind: "group", name: "Frame" },
      { id: "child", kind: "rect", name: "Image", parentId: "root" },
    ]);

    expect(rowStyle(html, "root")).toContain("padding-left:0");
    expect(rowStyle(html, "child")).toContain("padding-left:12");
    // The guide marks the parent's content origin, not the child's text start.
    expect(html).toMatch(/data-ui-guide="hierarchy"[^>]*style="left:0/);
  });

  it("adds one step per extra nesting level", () => {
    const html = renderLayers([
      { id: "root", kind: "group", name: "Frame" },
      { id: "child", kind: "group", name: "Card", parentId: "root" },
      { id: "leaf", kind: "rect", name: "Image", parentId: "child" },
    ]);

    expect(rowStyle(html, "leaf")).toContain("padding-left:24");
  });
});
