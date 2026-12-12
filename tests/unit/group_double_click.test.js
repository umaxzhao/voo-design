import { describe, expect, it, vi } from "vitest";
import { handleEditorDoubleClick } from "../../src/canvas/editor/editor_pointer_events.js";
import { TOOL } from "../../src/canvas/editor/editor_constants.js";

function createApi({ hit, nodes, selected, selectedGroup }) {
  return {
    getTool: vi.fn(() => TOOL.SELECT),
    toDocPoint: vi.fn(() => ({ x: 20, y: 30 })),
    nodeAtPoint: vi.fn(() => hit),
    getDocument: vi.fn(() => ({ nodes })),
    getSelected: vi.fn(() => selected),
    getSelectedNodes: vi.fn(() => (selected ? [selected] : [])),
    getSelectedIds: vi.fn(() => (selected ? [selected.id] : [])),
    getSelectedGroup: vi.fn(() => selectedGroup ?? null),
    setIsolationGroupId: vi.fn(),
    select: vi.fn(),
    enterGroup: vi.fn(() => true),
    selectExactly: vi.fn(),
    beginTextEdit: vi.fn(),
    beginEdit: vi.fn(),
    convertSelectedToPath: vi.fn(() => true),
  };
}

describe("double-click inside a selected group", () => {
  it("enters the group and selects the clicked child before editing it", () => {
    const group = { id: "folder", kind: "group" };
    const child = { id: "leaf", kind: "rect", parentId: "folder" };
    const api = createApi({
      hit: child,
      nodes: [group, child],
      // Canvas group selection lists every member, so the primary selected
      // node is the leaf even though the group is the selection unit.
      selected: child,
      selectedGroup: group,
    });

    handleEditorDoubleClick({ clientX: 20, clientY: 30 }, { api });

    expect(api.enterGroup).toHaveBeenCalledWith("leaf");
    expect(api.setIsolationGroupId).not.toHaveBeenCalled();
    expect(api.select).toHaveBeenCalledWith("leaf");
    expect(api.convertSelectedToPath).not.toHaveBeenCalled();
    expect(api.beginEdit).not.toHaveBeenCalled();
  });

  it("edits the leaf when the container was only selected by the first click", () => {
    const group = { id: "folder", kind: "group" };
    const child = { id: "leaf", kind: "rect", parentId: "folder" };
    const api = createApi({
      hit: child,
      nodes: [group, child],
      selected: child,
      selectedGroup: group,
    });

    // A double-click on an unselected canvas selects the group unit on its
    // first click; that incidental selection must not swallow the leaf edit.
    handleEditorDoubleClick(
      { clientX: 20, clientY: 30 },
      { api, selectionBeforeSequence: [] },
    );

    expect(api.enterGroup).not.toHaveBeenCalled();
    expect(api.convertSelectedToPath).toHaveBeenCalledWith("leaf");
    expect(api.selectExactly).toHaveBeenCalledWith(["leaf"]);
    expect(api.beginEdit).toHaveBeenCalledWith("leaf");
  });
});
