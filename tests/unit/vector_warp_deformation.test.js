import { describe, expect, it, vi } from "vitest";
import { drawNode } from "../../src/canvas/editor/render_node_dispatch.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";
import { requiresCanvas2dMediaFallback } from "../../src/canvas/editor/skia_scene_adapter.js";
import { requiresWorkspaceCanvas2d } from "../../src/canvas/editor/workspace-artwork-routing.js";
import { isPlainRect } from "../../src/canvas/editor/render_plain_rects.js";
import { isTileDocument } from "../../src/canvas/editor/raster_tiles.js";
import { isLayerCacheable } from "../../src/canvas/editor/layer_cache.js";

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
    clip: vi.fn(() => ops.push("clip")),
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
    drawImage: vi.fn((img) => ops.push({ op: "drawImage", img })),
    _ops: ops,
  };
  return ctx;
}

describe("vector and text live warp, perspective, and puppet deformation", () => {
  it("routes deformed vector/text nodes to Canvas2D and bypasses flat fast paths", () => {
    const perspectiveRect = {
      id: "rect-persp",
      kind: NODE_KIND.RECT,
      visible: true,
      x: 100,
      y: 100,
      width: 200,
      height: 150,
      fill: "#d4d4d4",
      perspectiveCorners: [
        { x: 0.1, y: 0 },
        { x: 0.9, y: 0.05 },
        { x: 1, y: 1 },
        { x: 0, y: 0.95 },
      ],
    };
    const warpedPath = {
      id: "path-warp",
      kind: NODE_KIND.PATH,
      pen: true,
      visible: true,
      x: 50,
      y: 50,
      width: 200,
      height: 200,
      fill: "#a7ffd4",
      warpMesh: {
        cols: 1,
        rows: 1,
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0.1 },
          { x: 0.1, y: 1 },
          { x: 1, y: 1 },
        ],
      },
    };
    const puppetText = {
      id: "text-puppet",
      kind: NODE_KIND.TEXT,
      visible: true,
      x: 0,
      y: 0,
      width: 120,
      height: 40,
      text: "Hello",
      puppetPins: [{ id: "p1", x: 0.5, y: 0.5, ox: 0.5, oy: 0.5 }],
    };

    expect(requiresCanvas2dMediaFallback({ nodes: [perspectiveRect] })).toBe(true);
    expect(requiresWorkspaceCanvas2d({ nodes: [perspectiveRect] })).toBe(true);
    expect(requiresCanvas2dMediaFallback({ nodes: [warpedPath] })).toBe(true);
    expect(requiresCanvas2dMediaFallback({ nodes: [puppetText] })).toBe(true);
    expect(isPlainRect(perspectiveRect)).toBe(false);
    expect(isTileDocument([perspectiveRect])).toBe(false);
    expect(isTileDocument([puppetText])).toBe(false);
    expect(isLayerCacheable({ ...perspectiveRect, layerBlur: 4 })).toBe(false);
  });

  it("renders a perspective-deformed vector rectangle through the mesh warper instead of flat fillRect", () => {
    const offCtx = makeMockCtx();
    const offCanvas = {
      width: 0,
      height: 0,
      getContext: () => offCtx,
    };
    const origDocument = globalThis.document;
    globalThis.document = {
      createElement: (tag) => (tag === "canvas" ? offCanvas : {}),
    };

    try {
      const mainCtx = makeMockCtx();
      const rectNode = {
        id: "rect-persp-1",
        kind: NODE_KIND.RECT,
        visible: true,
        x: 100,
        y: 100,
        width: 200,
        height: 160,
        fill: "#d4d4d4",
        stroke: "transparent",
        strokeWidth: 0,
        perspectiveCorners: [
          { x: 0.15, y: 0 },
          { x: 0.85, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
      };

      drawNode(mainCtx, rectNode, () => null, () => null);

      // The vector painted onto the offscreen surface, then mainCtx rendered
      // multiple warped mesh triangles from that offscreen canvas.
      expect(offCtx._ops).toContain("fillRect");
      expect(mainCtx._ops).not.toContain("fillRect");
      const draws = mainCtx._ops.filter(
        (entry) => entry?.op === "drawImage" && entry.img === offCanvas,
      );
      expect(draws.length).toBeGreaterThan(2);
    } finally {
      globalThis.document = origDocument;
    }
  });
});
