import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/canvas/editor/scene_renderer.js", () => ({
  draw: vi.fn(),
  resizeCanvas: vi.fn(),
}));

import { draw } from "../../src/canvas/editor/scene_renderer.js";
import { renderEngineStage } from "../../src/canvas/editor/editor_engine_render.js";
import { createEngineGroups } from "../../src/canvas/editor/editor_engine_groups.js";
import { frameSelectionUnit } from "../../src/canvas/editor/frame-selection-unit.js";
import { nodeAABB } from "../../src/canvas/editor/scene_geometry.js";
import { drawSelection } from "../../src/canvas/editor/chrome_selection.js";

const shape = (id, x, overrides = {}) => ({
  id,
  kind: "rect",
  parentId: null,
  x,
  y: 100,
  width: 80,
  height: 60,
  visible: true,
  fill: "#ffffff",
  ...overrides,
});

const stroked = (id, x, strokeAlign, strokeWidth = 8) =>
  shape(id, x, { stroke: "#000000", strokeWidth, strokeAlign });

function groupFixture(nodes, ids) {
  let doc = { width: 600, height: 500, nodes };
  const select = vi.fn();
  const setDoc = vi.fn((next) => {
    doc = next;
  });
  const api = createEngineGroups({
    getDoc: () => doc,
    setDoc,
    select,
    selectMany: vi.fn(),
    selection: { getIds: () => ids },
    clickUnitOf: (node) => frameSelectionUnit(doc, node),
    selectionUnits: () =>
      [...new Set(ids.map((id) => frameSelectionUnit(doc, doc.nodes.find((n) => n.id === id))))],
  });
  return { api, select, setDoc, doc: () => doc };
}

describe("stroke extent in node bounds", () => {
  it("expands an outside stroke by its full width", () => {
    expect(nodeAABB(stroked("a", 100, "outside"))).toEqual({
      x: 92, y: 92, width: 96, height: 76,
    });
  });

  it("expands a centred stroke by half its width and an inside stroke by none", () => {
    expect(nodeAABB(stroked("b", 100, "center"))).toEqual({
      x: 96, y: 96, width: 88, height: 68,
    });
    expect(nodeAABB(stroked("c", 100, "inside"))).toEqual({
      x: 100, y: 100, width: 80, height: 60,
    });
  });
});

describe("group bounds include stroke", () => {
  it("wraps the children's painted extent, not just their geometric boxes", () => {
    const f = groupFixture(
      [stroked("a", 100, "outside"), stroked("b", 220, "outside")],
      ["a", "b"],
    );
    f.api.groupSelection();
    const group = f.doc().nodes.find((node) => node.kind === "group");
    // Geometry union: x 100..300 (200 wide), y 100..160 (60 high).
    // An 8px outside stroke grows every side by 8.
    expect(group.x).toBeLessThanOrEqual(92);
    expect(group.y).toBeLessThanOrEqual(92);
    expect(group.width).toBeGreaterThanOrEqual(216);
    expect(group.height).toBeGreaterThanOrEqual(76);
  });
});

describe("selection bounds include stroke", () => {
  it("draws the selection rect around the painted extent of an outside stroke", () => {
    globalThis.window = { devicePixelRatio: 1 };
    const selected = stroked("a", 100, "outside");
    const noop = () => null;
    renderEngineStage({
      ctx: {},
      canvas: {},
      stage: { clientWidth: 800, clientHeight: 600 },
      doc: { width: 800, height: 600, nodes: [selected] },
      selection: { getId: () => selected.id, getIds: () => [selected.id] },
      selectedContainer: null,
      tool: "select",
      getEffectiveNode: (node) => node,
      viewportTools: { getViewport: () => ({ zoom: 1, x: 0, y: 0 }) },
      crop: { getCropRect: noop },
      annotations: { getEditingTextId: noop, getEditingRegionId: noop },
      maskTools: { api: { getLasso: noop }, maskSourceOf: noop },
      paintTools: { bitmapSourceOf: noop },
      penTools: { api: { getEdit: noop, getDraft: noop, insertionPreview: noop } },
    });
    const options = draw.mock.calls.at(-1)[1];
    expect(options.selectionRect).toEqual({ x: 92, y: 92, width: 96, height: 76 });
  });
});

describe("selection chrome follows the painted stroke", () => {
  it("does not put the frame outside an outside stroke it already contains", () => {
    const strokes = [];
    const ctx = {
      save() {}, restore() {}, fillRect() {},
      strokeRect(...rect) { strokes.push({ rect, width: this.lineWidth }); },
    };
    const node = stroked("a", 100, "outside");
    drawSelection(ctx, nodeAABB(node), { zoom: 1, panX: 0, panY: 0 }, true, node);
    const [x, , width] = strokes[0].rect;
    // The painted stroke starts at 92; the 1px frame is centred on that edge.
    expect(x).toBeGreaterThanOrEqual(92);
    expect(x).toBeLessThan(93);
    expect(x + width).toBeLessThanOrEqual(188.5);
  });
});
