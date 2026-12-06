import { describe, expect, it, vi } from "vitest";
import { createMaskBrush } from "../../src/canvas/editor/editor_mask_brush.js";
import { drawNode } from "../../src/canvas/editor/render_node_dispatch.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";
import { requiresCanvas2dMediaFallback } from "../../src/canvas/editor/skia_scene_adapter.js";
import { requiresWorkspaceCanvas2d } from "../../src/canvas/editor/workspace-artwork-routing.js";
import { isPlainRect } from "../../src/canvas/editor/render_plain_rects.js";
import { isTileDocument } from "../../src/canvas/editor/raster_tiles.js";
import { isLayerCacheable } from "../../src/canvas/editor/layer_cache.js";
import { createEngineToolsController } from "../../src/canvas/editor/editor_engine_tools.js";
import { TOOL } from "../../src/canvas/editor/editor_constants.js";
import { createPenEdit } from "../../src/canvas/editor/editor_pen_edit.js";

function makeMockCtx() {
  const ops = [];
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    transform: vi.fn(),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(() => ops.push("fill")),
    stroke: vi.fn(() => ops.push("stroke")),
    fillRect: vi.fn(() => ops.push("fillRect")),
    drawImage: vi.fn((img, x, y, w, h) =>
      ops.push({ op: "drawImage", gco: ctx.globalCompositeOperation, img, x, y, w, h }),
    ),
    _ops: ops,
  };
  return ctx;
}

describe("vector layer masks", () => {
  it("allows arming mask brush editing directly on vector path and rect nodes", () => {
    const doc = {
      nodes: [
        {
          id: "vec-1",
          kind: NODE_KIND.PATH,
          pen: true,
          x: 10,
          y: 20,
          width: 100,
          height: 120,
          fill: "#cccccc",
          maskId: "mask-1",
          points: [
            { x: 50, y: 0 },
            { x: 100, y: 60 },
            { x: 50, y: 120 },
            { x: 0, y: 60, close: true },
          ],
        },
        {
          id: "rect-1",
          kind: NODE_KIND.RECT,
          x: 0,
          y: 0,
          width: 80,
          height: 80,
          fill: "#ff0000",
        },
      ],
    };

    const brush = createMaskBrush({
      getDoc: () => doc,
      maskCanvasOf: () => null,
      markMaskDirty: () => {},
      requestRender: () => {},
      notify: () => {},
      select: () => {},
      getSelectedId: () => "vec-1",
      queueMaskPersist: () => Promise.resolve(),
    });

    expect(brush.beginMaskEdit("vec-1")).toBe(true);
    expect(brush.getMaskEdit()?.nodeId).toBe("vec-1");
    expect(brush.beginMaskEdit("rect-1")).toBe(true);
    expect(brush.getMaskEdit()?.nodeId).toBe("rect-1");
  });

  it("composites layer mask via destination-in when drawing a masked vector path", () => {
    const offCtx = makeMockCtx();
    const offCanvas = {
      width: 0,
      height: 0,
      getContext: () => offCtx,
    };
    const origDocument = globalThis.document;
    const origPath2D = globalThis.Path2D;
    globalThis.document = {
      createElement: (tag) => (tag === "canvas" ? offCanvas : {}),
    };
    globalThis.Path2D = class MockPath2D {
      moveTo() {}
      lineTo() {}
      bezierCurveTo() {}
      closePath() {}
    };

    try {
      const mainCtx = makeMockCtx();
      const maskBitmap = { width: 100, height: 120, kind: "mock-mask" };
      const vectorNode = {
        id: "vec-1",
        kind: NODE_KIND.PATH,
        pen: true,
        visible: true,
        x: 50,
        y: 60,
        width: 100,
        height: 120,
        baseWidth: 100,
        baseHeight: 120,
        fill: "#d4d4d4",
        stroke: "transparent",
        strokeWidth: 0,
        maskId: "mask-vec-1",
        points: [
          { x: 50, y: 0 },
          { x: 100, y: 60 },
          { x: 50, y: 120 },
          { x: 0, y: 60, close: true },
        ],
      };

      drawNode(
        mainCtx,
        vectorNode,
        () => null,
        (node) => (node.maskId ? maskBitmap : null),
      );

      // Offscreen drew the vector fill, then applied the mask with destination-in.
      expect(offCtx._ops).toContain("fill");
      expect(
        offCtx._ops.some(
          (entry) =>
            entry?.op === "drawImage" &&
            entry.gco === "destination-in" &&
            entry.img === maskBitmap,
        ),
      ).toBe(true);
      // Main canvas blitted the masked offscreen canvas back at the node's box.
      expect(
        mainCtx._ops.some(
          (entry) =>
            entry?.op === "drawImage" &&
            entry.img === offCanvas &&
            entry.x === 50 &&
            entry.y === 60 &&
            entry.w === 100 &&
            entry.h === 120,
        ),
      ).toBe(true);
    } finally {
      globalThis.document = origDocument;
      globalThis.Path2D = origPath2D;
    }
  });

  it("routes masked vector documents to Canvas2D and bypasses unmasked fast paths", () => {
    const maskedDiamond = {
      id: "diamond-1",
      kind: NODE_KIND.RECT,
      visible: true,
      x: 100,
      y: 100,
      width: 200,
      height: 200,
      rotation: 45,
      fill: "#d4d4d4",
      maskId: "mask-diamond",
    };
    const maskedPlainRect = {
      id: "rect-plain-masked",
      kind: NODE_KIND.RECT,
      visible: true,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      fill: "#d4d4d4",
      maskId: "mask-rect",
    };
    const maskedBlurRect = {
      ...maskedPlainRect,
      layerBlur: 4,
    };
    const maskedText = {
      id: "text-1",
      kind: NODE_KIND.TEXT,
      visible: true,
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      text: "Hello",
      maskId: "mask-text",
    };

    const doc = { width: 800, height: 600, nodes: [maskedDiamond] };
    expect(requiresCanvas2dMediaFallback(doc)).toBe(true);
    expect(requiresWorkspaceCanvas2d(doc)).toBe(true);
    expect(isPlainRect(maskedPlainRect)).toBe(false);
    expect(isTileDocument([maskedPlainRect])).toBe(false);
    expect(isTileDocument([maskedText])).toBe(false);
    expect(isLayerCacheable(maskedBlurRect)).toBe(false);
  });

  it("exits mask edit mode when switching to Select or Pen tools so vectors stay editable", () => {
    let maskEdit = { nodeId: "diamond-1", mode: "erase", size: 48, implicit: false };
    const endMaskEdit = vi.fn(() => {
      maskEdit = null;
    });
    const tools = createEngineToolsController({
      getDoc: () => ({ width: 800, height: 600, nodes: [] }),
      setDoc: () => {},
      selection: { getId: () => "diamond-1", getIds: () => ["diamond-1"] },
      crop: { active: () => false, cancel: () => {} },
      annotations: {},
      maskTools: {
        api: {
          getMaskEdit: () => maskEdit,
          endMaskEdit,
          cancelLasso: () => {},
        },
      },
      paintTools: { api: {} },
      penTools: { api: {} },
      selectionController: {
        getMarqueeMode: () => "rect",
        cancelPolygonLasso: () => {},
        cancelMagneticLasso: () => {},
        getSelectionTransform: () => null,
        setSelectionTransform: () => {},
      },
      requestRender: () => {},
      notify: () => {},
    });

    // Switching between brush/eraser/hand keeps mask editing active.
    tools.setTool(TOOL.ERASER);
    expect(endMaskEdit).not.toHaveBeenCalled();
    tools.setTool(TOOL.HAND);
    expect(endMaskEdit).not.toHaveBeenCalled();

    // Switching to Select exits mask editing immediately so vector properties & handles return.
    tools.setTool(TOOL.SELECT);
    expect(endMaskEdit).toHaveBeenCalledTimes(1);

    // Re-arm and switch to Pen: also exits mask editing.
    maskEdit = { nodeId: "diamond-1", mode: "erase", size: 48, implicit: false };
    tools.setTool(TOOL.PEN);
    expect(endMaskEdit).toHaveBeenCalledTimes(2);
  });

  it("keeps a vector layer mask stationary in world space when anchors are dragged/rebased", () => {
    const node = {
      id: "vec-masked",
      kind: NODE_KIND.PATH,
      pen: true,
      visible: true,
      x: 100,
      y: 100,
      width: 200,
      height: 200,
      baseWidth: 200,
      baseHeight: 200,
      fill: "#d4d4d4",
      stroke: "transparent",
      strokeWidth: 0,
      maskId: "mask-pinned",
      points: [
        { x: 100, y: 0 },
        { x: 200, y: 100 },
        { x: 100, y: 200 },
        { x: 0, y: 100, close: true },
      ],
    };

    const penEdit = createPenEdit({
      getDoc: () => ({ nodes: [node] }),
      setDoc: () => {},
      select: () => {},
      requestRender: () => {},
      notify: () => {},
      getZoom: () => 1,
      onResetSubTool: () => {},
    });

    // Drag the top anchor upward by 60px and left anchor left by 40px.
    const movedPoints = [
      { x: 100, y: -60 },
      { x: 200, y: 100 },
      { x: 100, y: 200 },
      { x: -40, y: 100, close: true },
    ];
    const rebased = penEdit.rebasePenNodeBounds(node, movedPoints);

    // Vector bounds expanded to wrap the new vertices...
    expect(rebased.x).toBe(60);
    expect(rebased.y).toBe(40);
    expect(rebased.width).toBe(240);
    expect(rebased.height).toBe(260);

    // ...while the mask's world-space box stays pinned at (100, 100, 200, 200).
    expect(rebased.maskBox).toEqual({
      dx: 40,
      dy: 60,
      width: 200,
      height: 200,
    });
    expect(rebased.x + rebased.maskBox.dx).toBe(100);
    expect(rebased.y + rebased.maskBox.dy).toBe(100);
    expect(rebased.maskBox.width).toBe(200);
    expect(rebased.maskBox.height).toBe(200);

    // Drawing the rebased node paints the mask at its stationary world box (100, 100, 200, 200).
    const created = [];
    const origDocument = globalThis.document;
    const origPath2D = globalThis.Path2D;
    globalThis.document = {
      createElement: () => {
        const ctx = makeMockCtx();
        ctx.clearRect = vi.fn();
        const c = { width: 0, height: 0, getContext: () => ctx, _ctx: ctx };
        created.push(c);
        return c;
      },
    };
    globalThis.Path2D = class MockPath2D {
      moveTo() {}
      lineTo() {}
      bezierCurveTo() {}
      closePath() {}
    };

    try {
      const mainCtx = makeMockCtx();
      const maskBitmap = { width: 200, height: 200, kind: "stationary-mask" };
      drawNode(mainCtx, rebased, () => null, () => maskBitmap);

      // created[0] = offCanvas, created[1] = maskPass
      expect(created.length).toBe(2);
      const maskPassCtx = created[1]._ctx;
      expect(
        maskPassCtx._ops.some(
          (entry) =>
            entry?.op === "drawImage" &&
            entry.img === maskBitmap &&
            entry.x === 100 &&
            entry.y === 100 &&
            entry.w === 200 &&
            entry.h === 200,
        ),
      ).toBe(true);
    } finally {
      globalThis.document = origDocument;
      globalThis.Path2D = origPath2D;
    }
  });
});
