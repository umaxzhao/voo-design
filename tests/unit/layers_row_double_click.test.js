// Double-clicking a group row in the Layers panel should drill into the
// group the way a canvas double-click does, while a plain layer row keeps
// the rename gesture its name already offers.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { layerRowDoubleClickAction } from "../../src/canvas/components/editor_canvas_tree_nav.js";

describe("layer row double-click", () => {
  it("drills into a group instead of renaming it", () => {
    const onEnterGroup = vi.fn();
    const onStartRename = vi.fn();
    expect(
      layerRowDoubleClickAction({
        node: { id: "group-1", kind: "group" },
        onEnterGroup,
        onStartRename,
      }),
    ).toBe("enter-group");
    expect(onEnterGroup).toHaveBeenCalledWith("group-1");
    expect(onStartRename).not.toHaveBeenCalled();
  });

  it("drills into a boolean container too", () => {
    const onEnterGroup = vi.fn();
    expect(
      layerRowDoubleClickAction({
        node: { id: "bool-1", kind: "boolean" },
        onEnterGroup,
      }),
    ).toBe("enter-group");
    expect(onEnterGroup).toHaveBeenCalledWith("bool-1");
  });

  it("renames a plain layer row", () => {
    const onEnterGroup = vi.fn();
    const onStartRename = vi.fn();
    expect(
      layerRowDoubleClickAction({
        node: { id: "rect-1", kind: "rect" },
        onEnterGroup,
        onStartRename,
      }),
    ).toBe("rename");
    expect(onStartRename).toHaveBeenCalledWith("rect-1");
    expect(onEnterGroup).not.toHaveBeenCalled();
  });

  it("does nothing without a node", () => {
    expect(layerRowDoubleClickAction({ node: null })).toBeNull();
  });

  it("is wired to the row body", () => {
    const source = readFileSync(
      "src/canvas/components/editor_layer_row.jsx",
      "utf8",
    );
    expect(source).toContain("layerRowDoubleClickAction");
  });
});
