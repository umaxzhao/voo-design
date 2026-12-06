import { afterEach, describe, expect, it, vi } from "vitest";
import {
  docRectToScreenRect,
  hitTestBotDropTarget,
} from "../../src/canvas/components/agent-panel/design_bot_canvas_drop.jsx";
import {
  clearBotSelectionAccent,
  getBotSelectionAccent,
  setBotSelectionAccent,
} from "../../src/canvas/editor/chrome-agent-feedback.js";
import { drawSelection } from "../../src/canvas/editor/chrome_selection.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";

function makeMockEditor({ hitNode = null, doc = null } = {}) {
  return {
    canvas: {
      getBoundingClientRect: () => ({ left: 100, top: 50, width: 1000, height: 700 }),
    },
    getViewport: () => ({ panX: 40, panY: 20, zoom: 0.5 }),
    nodeAtPoint: vi.fn(() => hitNode),
    getDocument: () => doc,
    requestRender: vi.fn(),
  };
}

function makeMockCtx() {
  const strokes = [];
  const ctx = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(() => strokes.push(ctx.strokeStyle)),
    fillRect: vi.fn(),
    strokeRect: vi.fn(() => strokes.push(ctx.strokeStyle)),
    fillText: vi.fn(),
    measureText: () => ({ width: 64 }),
    setLineDash: vi.fn(),
    _strokes: strokes,
  };
  return ctx;
}

describe("design bot drag target selection and Bot-colored border", () => {
  afterEach(() => {
    clearBotSelectionAccent();
  });

  it("hit-tests a Frame or object under the dragged Bot cursor and converts bounds to screen space", () => {
    const frameNode = {
      id: "frame-1",
      kind: NODE_KIND.GROUP,
      isFrame: true,
      name: "Hero Frame",
      x: 100,
      y: 200,
      width: 400,
      height: 600,
    };
    const editor = makeMockEditor({ hitNode: frameNode });

    const target = hitTestBotDropTarget(260, 220, editor);
    expect(target).not.toBeNull();
    expect(target.kind).toBe("node");
    expect(target.id).toBe("frame-1");
    expect(target.name).toBe("Hero Frame");
    expect(target.docRect).toEqual({ x: 100, y: 200, width: 400, height: 600 });
    expect(target.screenRect).toEqual(docRectToScreenRect(target.docRect, editor));
    expect(target.screenRect).toEqual({ x: 190, y: 170, width: 200, height: 300 });
  });

  it("falls back to the page canvas when no node is hit inside the artboard", () => {
    const doc = {
      canvasId: "page-1",
      name: "Design 1",
      isCanvasRoot: false,
      width: 800,
      height: 600,
    };
    const editor = makeMockEditor({ hitNode: null, doc });

    // (clientX=240, clientY=170) -> docPt = ((240-100-40)/0.5, (170-50-20)/0.5) = (200, 200)
    const target = hitTestBotDropTarget(240, 170, editor);
    expect(target).not.toBeNull();
    expect(target.kind).toBe("canvas");
    expect(target.name).toBe("Design 1");
    expect(target.docRect).toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });

  it("uses engine toDocPoint / toScreenPoint when artboard stage is offset from outer workspace canvas", () => {
    const stageRect = { left: 420, top: 180 };
    const vp = { panX: 0, panY: 0, zoom: 0.5 };
    const node = {
      id: "center-box",
      kind: NODE_KIND.SHAPE,
      name: "Center Box",
      x: 200,
      y: 160,
      width: 300,
      height: 200,
    };
    const editorWithoutCanvasProp = {
      getViewport: () => vp,
      toDocPoint: (cx, cy) => ({
        x: (cx - stageRect.left - vp.panX) / vp.zoom,
        y: (cy - stageRect.top - vp.panY) / vp.zoom,
      }),
      toScreenPoint: (dx, dy) => ({
        x: stageRect.left + vp.panX + dx * vp.zoom,
        y: stageRect.top + vp.panY + dy * vp.zoom,
      }),
      nodeAtPoint: vi.fn((pt) =>
        pt.x >= node.x &&
        pt.x <= node.x + node.width &&
        pt.y >= node.y &&
        pt.y <= node.y + node.height
          ? node
          : null,
      ),
      getDocument: () => null,
    };

    // Screen center of node: x = 420 + 350*0.5 = 595, y = 180 + 260*0.5 = 310
    const target = hitTestBotDropTarget(595, 310, editorWithoutCanvasProp);
    expect(target).not.toBeNull();
    expect(target.id).toBe("center-box");
    expect(target.screenRect).toEqual({ x: 520, y: 260, width: 150, height: 100 });

    // Also verify inverse path when only toDocPoint is exposed (no toScreenPoint)
    const { toScreenPoint: _omit, ...docPointOnlyEditor } = editorWithoutCanvasProp;
    expect(docRectToScreenRect(node, docPointOnlyEditor)).toEqual({
      x: 520,
      y: 260,
      width: 150,
      height: 100,
    });
  });

  it("paints the selected Frame/object border and handles in the dropped Bot's signature color", () => {
    const milo = { id: "milo", bot: { codename: "Milo", color: "#FACC15" } };
    const editor = makeMockEditor();
    const frameNode = {
      id: "frame-milo",
      kind: NODE_KIND.GROUP,
      isFrame: true,
      x: 100,
      y: 100,
      width: 300,
      height: 400,
    };

    setBotSelectionAccent({
      nodeId: frameNode.id,
      color: milo.bot.color,
      bot: milo,
      editor,
    });
    expect(getBotSelectionAccent(frameNode.id)?.color).toBe("#FACC15");
    expect(editor.requestRender).toHaveBeenCalled();

    const ctx = makeMockCtx();
    drawSelection(
      ctx,
      { x: 100, y: 100, width: 300, height: 400 },
      { panX: 0, panY: 0, zoom: 1 },
      true,
      frameNode,
    );

    expect(ctx._strokes.length).toBeGreaterThan(0);
    expect(ctx._strokes.every((color) => color === "#FACC15")).toBe(true);
  });
});
