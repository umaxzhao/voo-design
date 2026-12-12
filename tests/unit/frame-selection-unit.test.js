import { describe, expect, it } from "vitest";
import { createEngineNodesController } from "../../src/canvas/editor/editor_engine_nodes.js";
import { createSelection } from "../../src/canvas/editor/editor_selection.js";
import { nodeAtPoint } from "../../src/canvas/editor/doc_ops_nodes.js";
import { canvasClickTarget, canvasDrillTarget, frameSelectionUnit } from "../../src/canvas/editor/frame-selection-unit.js";
import { topLevelGroupOf } from "../../src/canvas/editor/scene_model_groups.js";

const box = { x: 0, y: 0, width: 400, height: 300, visible: true };
const frame = { ...box, id: "frame", kind: "group", isFrame: true, clipContent: true };
const first = { ...box, id: "first", kind: "rect", x: 100, y: 100, width: 32, height: 32, parentId: frame.id };
const second = { ...first, id: "second", x: 200 };
const group = { ...box, id: "group", kind: "group", parentId: frame.id };
const inner = { ...first, id: "inner", parentId: group.id };
const sibling = { ...second, id: "sibling", parentId: group.id };

function controller(nodes) {
  let doc = { width: 1200, height: 800, isCanvasRoot: true, nodes };
  return createEngineNodesController({ getDoc: () => doc, setDoc: next => { doc = next; },
    selection: createSelection(), getEffectiveNode: node => node, requestRender() {}, notify() {}, cache: {} });
}

describe("Frame selection boundaries", () => {
  it("keeps a direct child independent while preserving structural ancestry queries", () => {
    const doc = { nodes: [frame, first, second] };
    expect(frameSelectionUnit(doc, first)).toBe(first);
    expect(topLevelGroupOf(doc, first)).toBe(frame);
    const api = controller(doc.nodes);
    api.select(first.id);
    expect(api.getSelectedIds()).toEqual([first.id]);
    expect(api.getSelectedGroup()).toBeNull();
    expect(api.selectionUnits()).toEqual([first]);
  });

  it("selects ordinary groups inside a Frame as a unit and supports entering them", () => {
    const api = controller([frame, group, inner, sibling]);
    api.select(inner.id);
    expect(api.getSelectedIds()).toEqual([inner.id, sibling.id]);
    expect(api.getSelectedGroup()?.id).toBe(group.id);
    expect(api.selectionUnits()).toEqual([group]);
    api.setIsolationGroupId(group.id);
    api.select(inner.id);
    expect(api.getSelectedIds()).toEqual([inner.id]);
  });

  it("retains ordinary group promotion outside a Frame", () => {
    const folder = { ...group, parentId: null };
    const doc = { nodes: [folder, inner, sibling] };
    expect(frameSelectionUnit(doc, inner)).toBe(folder);
    const api = controller(doc.nodes);
    api.select(inner.id);
    expect(api.getSelectedIds()).toEqual([inner.id, sibling.id]);
    expect(api.getSelectedGroup()?.id).toBe(folder.id);
  });

  it("allows exact/multi/Shift-style child sets without promoting them back to a Frame", () => {
    const api = controller([frame, first, second]);
    api.select(first.id); api.toggleSelect(second.id);
    expect(api.getSelectedIds()).toEqual([first.id, second.id]);
    expect(api.selectionUnits()).toEqual([first, second]);
    api.toggleSelect(first.id);
    expect(api.getSelectedIds()).toEqual([second.id]);
    api.selectMany([first.id, second.id]);
    expect(api.selectionUnits()).toEqual([first, second]);
  });

  it("selects the Frame itself so movement expands to its descendants once", () => {
    const api = controller([frame, first, second]);
    api.select(frame.id);
    expect(api.getSelectedIds()).toEqual([frame.id]);
    expect(api.getSelectedGroup()?.id).toBe(frame.id);
    expect(new Set(api.expandMoveSet([frame.id]))).toEqual(new Set([frame.id, first.id, second.id]));
    api.selectGroup(frame.id);
    expect(api.getSelectedIds()).toEqual([frame.id]);
    expect(api.selectionUnits()).toEqual([frame]);
  });

  it("stops at the nearest nested Frame and still promotes Boolean containers", () => {
    const nested = { ...frame, id: "nested", parentId: frame.id };
    const boolean = { ...box, id: "boolean", kind: "boolean", parentId: nested.id };
    const node = { ...first, parentId: boolean.id };
    expect(frameSelectionUnit({ nodes: [frame, nested, boolean, node] }, node)).toBe(boolean);
  });

  it("does not loop or promote a child through malformed ancestry", () => {
    const broken = { ...first, parentId: "missing" };
    expect(frameSelectionUnit({ nodes: [broken] }, broken)).toBe(broken);
    const cyclic = { ...group, parentId: first.id };
    const node = { ...first, parentId: group.id };
    expect(frameSelectionUnit({ nodes: [node, cyclic] }, node)).toBe(node);
  });
});

describe("Level-by-level canvas selection", () => {
  const page = { ...frame, id: "page" };
  const section = { ...frame, id: "section", parentId: "page", isSection: true, containerType: "section" };
  const card = { ...frame, id: "card", parentId: "section" };
  const title = { ...first, id: "title", parentId: "card" };
  const other = { ...frame, id: "other", parentId: "page", x: 500 };
  const doc = { nodes: [page, section, card, title, other] };

  it("selects the outermost frame, drills through Sections and keeps a selected group unit", () => {
    expect(canvasClickTarget(doc, title, {}).id).toBe("page");
    expect(canvasClickTarget(doc, title, { selectedIds: ["page"] }).id).toBe("page");
    expect(canvasClickTarget(doc, title, { selectedIds: ["section"] }).id).toBe("card");
    expect(canvasClickTarget(doc, other, { selectedIds: ["section"] }).id).toBe("other");
    expect(canvasClickTarget(doc, title, { selectedIds: [title.id] }).id).toBe("title");
    expect(canvasClickTarget(doc, title, { selectedIds: [title.id], selectedGroupId: card.id }).id).toBe(card.id);
    expect(canvasClickTarget(doc, title, { selectedIds: [card.id, title.id] }).id).toBe(card.id);
  });

  it("skips a Section and selects the Frame underneath it directly", () => {
    // Section is organizational: clicking its contents never stops on it.
    expect(canvasClickTarget(doc, title, { selectedIds: ["section"] }).id).toBe("card");
    expect(canvasClickTarget(doc, title, {}).id).toBe("page");
    const noPage = { nodes: [section, card, title] };
    expect(canvasClickTarget(noPage, title, {}).id).toBe("card");
  });

  it("selects the direct child, not the whole group, while a group is isolated", () => {
    const isolatedDoc = { nodes: [frame, group, inner, sibling] };
    expect(canvasClickTarget(isolatedDoc, sibling, { isolationGroupId: group.id }).id).toBe("sibling");
    expect(canvasClickTarget(isolatedDoc, inner, { isolationGroupId: group.id }).id).toBe("inner");
    // A node outside the isolated subtree keeps its normal click target.
    expect(canvasClickTarget(isolatedDoc, first, { isolationGroupId: group.id }).id).toBe("first");
  });

  it("moves one level closer on each double-click, then edits the leaf", () => {
    expect(canvasDrillTarget(doc, title, {}).node.id).toBe("page");
    expect(canvasDrillTarget(doc, title, { selectedIds: ["page"] })).toEqual({ action: "select", node: section });
    expect(canvasDrillTarget(doc, title, { selectedIds: ["section"] })).toEqual({ action: "select", node: card });
    expect(canvasDrillTarget(doc, title, { selectedIds: ["card"] })).toEqual({ action: "select", node: title });
    expect(canvasDrillTarget(doc, title, { selectedIds: ["title"] })).toEqual({ action: "edit", node: title });
  });
});

describe("Frame hit surfaces", () => {
  it("hits children before the Frame, and the Frame only on its empty surface", () => {
    const doc = { nodes: [frame, first, second] };
    expect(nodeAtPoint(doc, { x: 116, y: 116 })?.id).toBe(first.id);
    expect(nodeAtPoint(doc, { x: 216, y: 116 })?.id).toBe(second.id);
    expect(nodeAtPoint(doc, { x: 300, y: 230 })?.id).toBe(frame.id);
    expect(nodeAtPoint(doc, { x: 500, y: 230 })).toBeNull();
  });

  it("keeps ordinary folders non-interactive and honors hidden/locked Frame ancestry", () => {
    expect(nodeAtPoint({ nodes: [{ ...frame, isFrame: false }, first] }, { x: 300, y: 230 })).toBeNull();
    expect(nodeAtPoint({ nodes: [{ ...frame, visible: false }, first] }, { x: 116, y: 116 })).toBeNull();
    expect(nodeAtPoint({ nodes: [{ ...frame, locked: true }, first] }, { x: 116, y: 116 })).toBeNull();
  });

  it("prefers the visible leaf in nested frames and keeps each frame surface", () => {
    const nested = { ...frame, id: "nested", parentId: frame.id, x: 100, y: 100, width: 200, height: 200 };
    const leaf = { ...first, id: "leaf", parentId: nested.id, x: 140, y: 140 };
    const doc = { nodes: [frame, nested, leaf] };
    expect(nodeAtPoint(doc, { x: 150, y: 150 })?.id).toBe("leaf");
    expect(nodeAtPoint(doc, { x: 280, y: 280 })?.id).toBe("nested");
    expect(nodeAtPoint(doc, { x: 20, y: 20 })?.id).toBe("frame");
    expect(canvasClickTarget(doc, nodeAtPoint(doc, { x: 150, y: 150 })).id).toBe("leaf");
    expect(canvasClickTarget(doc, nodeAtPoint(doc, { x: 280, y: 280 })).id).toBe("nested");
  });

  it("skips locked or hidden children without losing the frame surface", () => {
    const doc = { nodes: [frame, { ...first, id: "locked-child", locked: true }, { ...second, id: "hidden-child", visible: false }] };
    expect(nodeAtPoint(doc, { x: 116, y: 116 })?.id).toBe("frame");
    expect(nodeAtPoint(doc, { x: 216, y: 116 })?.id).toBe("frame");
  });

  it("hits a rotated child through its local coordinates", () => {
    const rotated = { ...first, id: "rotated", x: 100, y: 100, width: 40, height: 40, rotation: 45 };
    const doc = { nodes: [frame, rotated] };
    expect(nodeAtPoint(doc, { x: 120, y: 120 })?.id).toBe("rotated");
  });
});
