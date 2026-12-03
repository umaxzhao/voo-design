import { describe, expect, it, vi } from "vitest";
import { startNodeMoveGesture } from "../../src/canvas/editor/move-gesture-start.js";

function createStackApi() {
  const nodes = [
    { id: "bottom", kind: "rect", x: 0, y: 0, width: 20, height: 20 },
    { id: "top", kind: "rect", x: 0, y: 0, width: 20, height: 20 },
  ];
  let selectedIds = ["top"];
  const api = {
    getDocument: () => ({ nodes }),
    nodesAtPoint: vi.fn(() => [nodes[1], nodes[0]]),
    nodeAtPoint: vi.fn(() => nodes[1]),
    isSelected: id => selectedIds.includes(id),
    getSelected: () => nodes.find(node => selectedIds.includes(node.id)) ?? null,
    getSelectedIds: () => selectedIds,
    getSelectedNodes: () => nodes.filter(node => selectedIds.includes(node.id)),
    getSelectedGroup: () => null,
    selectExactly: vi.fn(ids => { selectedIds = [...ids]; }),
    select: vi.fn(id => { selectedIds = id ? [id] : []; }),
  };
  return { api, nodes };
}

describe("overlapping layer selection", () => {
  it.each([
    ["Meta", { metaKey: true, ctrlKey: false }],
    ["Control", { metaKey: false, ctrlKey: true }],
  ])("cycles to the next layer with Alt+%s-click", (_label, modifiers) => {
    const { api, nodes } = createStackApi();
    const setGesture = vi.fn();

    expect(startNodeMoveGesture({
      api,
      event: { ...modifiers, altKey: true, shiftKey: false },
      point: { x: 10, y: 10 },
      setGesture,
    })).toBe(true);

    expect(api.nodesAtPoint).toHaveBeenCalledWith({ x: 10, y: 10 });
    expect(api.selectExactly).toHaveBeenCalledWith(["bottom"]);
    expect(api.select).not.toHaveBeenCalled();
    expect(setGesture).toHaveBeenCalledWith(expect.objectContaining({
      id: "bottom",
      origins: [{ id: "bottom", x: 0, y: 0 }],
      beginDuplicate: null,
    }));
    expect(nodes.map(node => node.id)).toEqual(["bottom", "top"]);
  });
});

describe("selected layer bounds after a missed artwork hit", () => {
  it("leaves empty space available for a marquee", () => {
    const { api } = createStackApi();
    api.nodeAtPoint.mockReturnValue(null);
    const setGesture = vi.fn();
    expect(startNodeMoveGesture({ api, event: {}, point: { x: 40, y: 40 }, setGesture })).toBe(false);
    expect(setGesture).not.toHaveBeenCalled();
  });

  it("uses the rotated selected box for a move when artwork misses", () => {
    const { api, nodes } = createStackApi();
    Object.assign(nodes[1], { rotation: 90, width: 40, height: 10 });
    api.nodeAtPoint.mockReturnValue(null);
    const setGesture = vi.fn();
    expect(startNodeMoveGesture({ api, event: {}, point: { x: 20, y: 20 }, setGesture })).toBe(true);
    expect(setGesture).toHaveBeenCalledWith(expect.objectContaining({ kind: "move", id: "top" }));
  });

  it.each(["hidden layer", "hidden parent"])("ignores a %s retained in the selection", scenario => {
    const { api, nodes } = createStackApi();
    if (scenario === "hidden layer") nodes[1].visible = false;
    else {
      Object.assign(nodes[0], { kind: "group", visible: false });
      nodes[1].parentId = nodes[0].id;
    }
    api.nodeAtPoint.mockReturnValue(null);
    expect(startNodeMoveGesture({ api, event: {}, point: { x: 10, y: 10 }, setGesture: vi.fn() })).toBe(false);
  });
});
