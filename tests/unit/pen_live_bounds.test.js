import { describe, expect, it } from "vitest";
import { createPenEdit } from "../../src/canvas/editor/editor_pen_edit.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";

function makeHarness(node) {
  let doc = { nodes: [node] };
  const penEdit = createPenEdit({
    getDoc: () => doc,
    setDoc: (next) => {
      doc = next;
    },
    requestRender: () => {},
    getZoom: () => 1,
  });
  return {
    penEdit,
    getNode: () => doc.nodes[0],
  };
}

describe("live vector path bounding box tracking", () => {
  it("shrinks and expands bounding box in real time while dragging an anchor", () => {
    // 4-vertex diamond inside 200x200 box at (100, 100), fill-only (no stroke).
    const { penEdit, getNode } = makeHarness({
      id: "poly-1",
      kind: NODE_KIND.PATH,
      pen: true,
      x: 100,
      y: 100,
      width: 200,
      height: 200,
      baseWidth: 200,
      baseHeight: 200,
      fill: "#d4d4d4",
      stroke: "transparent",
      strokeWidth: 0,
      points: [
        { x: 100, y: 0 },
        { x: 200, y: 100 },
        { x: 100, y: 200 },
        { x: 0, y: 100, close: true },
      ],
    });

    penEdit.beginEdit("poly-1");

    // Grab top vertex at world (200, 100) and drag down by 40px -> box top should move to 140, height to 160 LIVE.
    expect(penEdit.editDown({ x: 200, y: 100 })).toBe(true);
    penEdit.editMove({ x: 200, y: 140 });
    expect(getNode().y).toBeCloseTo(140, 2);
    expect(getNode().height).toBeCloseTo(160, 2);
    penEdit.editUp();
    expect(getNode().y).toBeCloseTo(140, 2);
    expect(getNode().height).toBeCloseTo(160, 2);

    // Grab right vertex at world (300, 200) and drag left by 50px -> width should shrink from 200 to 150 LIVE.
    expect(penEdit.editDown({ x: 300, y: 200 })).toBe(true);
    penEdit.editMove({ x: 250, y: 200 });
    expect(getNode().x).toBeCloseTo(100, 2);
    expect(getNode().width).toBeCloseTo(150, 2);
    penEdit.editUp();
    expect(getNode().width).toBeCloseTo(150, 2);
  });

  it("tightens bounding box when nudging an anchor inward with keyboard", () => {
    const { penEdit, getNode } = makeHarness({
      id: "poly-2",
      kind: NODE_KIND.PATH,
      pen: true,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      baseWidth: 100,
      baseHeight: 100,
      fill: "#ffffff",
      stroke: "transparent",
      strokeWidth: 0,
      points: [
        { x: 50, y: 0 },
        { x: 100, y: 50 },
        { x: 50, y: 100 },
        { x: 0, y: 50, close: true },
      ],
    });

    penEdit.beginEdit("poly-2");
    penEdit.editDown({ x: 50, y: 0 });
    penEdit.editUp();
    penEdit.nudgeActiveAnchor(0, 20);
    expect(getNode().y).toBeCloseTo(20, 2);
    expect(getNode().height).toBeCloseTo(80, 2);
  });
});
