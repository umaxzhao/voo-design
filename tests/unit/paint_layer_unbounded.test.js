import { describe, expect, it, vi } from "vitest";
import {
  clampRectToDoc,
  expandPaintLayer,
} from "../../src/canvas/editor/editor_paint_layer.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";

describe("free-canvas paint layer unbounded expansion", () => {
  it("does not clip negative coordinates or outer edges on an unbounded free canvas", () => {
    const freeDoc = { isCanvasRoot: true, width: 1200, height: 800, nodes: [] };
    expect(clampRectToDoc({ x: -40.2, y: -120.7, width: 80, height: 60 }, freeDoc)).toEqual({
      x: -41,
      y: -121,
      width: 81,
      height: 61,
    });

    const artboardDoc = { isCanvasRoot: false, width: 1200, height: 800, nodes: [] };
    expect(clampRectToDoc({ x: -40, y: -120, width: 80, height: 60 }, artboardDoc)).toBeNull();
    expect(clampRectToDoc({ x: -10, y: -20, width: 50, height: 50 }, artboardDoc)).toEqual({
      x: 0,
      y: 0,
      width: 40,
      height: 30,
    });
  });

  it("expands a paint layer upward above y=0 on a free canvas and preserves existing pixels at offset", () => {
    const drawImage = vi.fn();
    const createdCanvases = [];
    const origDocument = globalThis.document;
    globalThis.document = {
      createElement: () => {
        const c = { width: 0, height: 0, getContext: () => ({ drawImage }) };
        createdCanvases.push(c);
        return c;
      },
    };

    try {
      const initialCanvas = { width: 200, height: 200 };
      let doc = {
        isCanvasRoot: true,
        width: 1200,
        height: 800,
        nodes: [
          {
            id: "paint-1",
            kind: NODE_KIND.IMAGE,
            paint: true,
            x: 100,
            y: 0,
            width: 200,
            height: 200,
          },
        ],
      };
      const paintCanvases = new Map([["paint-1", { canvas: initialCanvas }]]);
      const markPaintDirty = vi.fn();

      const grown = expandPaintLayer(
        {
          getDoc: () => doc,
          setDoc: (next) => {
            doc = next;
          },
          paintCanvases,
          releaseBitmap: vi.fn(),
          markPaintDirty,
        },
        doc.nodes[0],
        { x: 150, y: -80, width: 40, height: 40 },
      );

      expect(grown.y).toBe(-80);
      expect(grown.height).toBe(280);
      expect(grown.x).toBe(100);
      expect(grown.width).toBe(200);
      expect(drawImage).toHaveBeenCalledWith(initialCanvas, 0, 80);
      expect(markPaintDirty).toHaveBeenCalledWith("paint-1");
    } finally {
      globalThis.document = origDocument;
    }
  });
});
