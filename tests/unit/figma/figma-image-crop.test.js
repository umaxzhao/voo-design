import { describe, expect, it } from "vitest";
import { figmaImagePaint } from "../../../src/canvas/figma/figma-image-paint.js";
import { imagePaintMatrix } from "../../../src/canvas/editor/image-paint-layout.js";
import { imageFilterAdjustments } from "../../../src/canvas/figma/figma-scene-paints.js";

describe("Figma image paint semantics", () => {
  it("keeps native manual crops while ignoring inactive crop matrices on Fill", () => {
    const transform = { m00: .5, m01: 0, m02: .25, m10: 0, m11: .5, m12: .25 };
    const crop = figmaImagePaint({ imageScaleMode: "STRETCH", transform });
    expect(crop).toEqual({ imageScaleMode: "crop", imageTransform: [.5, 0, 0, .5, .25, .25] });
    expect(figmaImagePaint({ imageScaleMode: "FILL", transform })).toEqual({ imageScaleMode: "fill" });
    expect(imagePaintMatrix({ x: 10, y: 20, width: 100, height: 100, ...crop }, 200, 200))
      .toEqual([1, -0, -0, 1, -40, -30]);
  });

  it("rotates a fill about the node centre in native +90 steps", () => {
    const box = { x: 0, y: 0, width: 100, height: 100 };
    const [a, b, c, d, e, f] = imagePaintMatrix({ ...box, imageScaleMode: "fill", imageRotation: 90 }, 100, 100);
    // Clockwise quarter turn: the source x axis becomes the node y axis.
    expect(a).toBeCloseTo(0, 6);
    expect(b).toBeCloseTo(1, 6);
    expect(c).toBeCloseTo(-1, 6);
    expect(d).toBeCloseTo(0, 6);
    expect(e).toBeCloseTo(100, 6);
    expect(f).toBeCloseTo(0, 6);
  });

  it("scales native image filter sliders into the editor adjustment ranges", () => {
    const modern = imageFilterAdjustments({ fillPaints: [{ paintFilter: { contrast: -1, temperature: .25 } }] });
    expect(modern.contrast).toMatchObject({ enabled: true, value: -100 });
    expect(modern.temperature).toMatchObject({ enabled: true, value: 25 });
    const legacy = imageFilterAdjustments({ fillPaints: [{ filterColorAdjust: { highlights: .5 } }] });
    expect(legacy.highlights).toMatchObject({ enabled: true, value: 50 });
    expect(imageFilterAdjustments({ fillPaints: [{ paintFilter: {} }] })).toBeNull();
  });

  it("uses image aspect ratio for Fill/Fit and respects tile scale", () => {
    const box = { x: 0, y: 0, width: 100, height: 100 };
    expect(imagePaintMatrix({ ...box, imageScaleMode: "fill" }, 200, 100)).toEqual([1, 0, 0, 1, -50, 0]);
    expect(imagePaintMatrix({ ...box, imageScaleMode: "fit" }, 200, 100)).toEqual([.5, 0, 0, .5, 0, 25]);
    expect(figmaImagePaint({ imageScaleMode: "TILE", scale: .5 })).toEqual({ imageScaleMode: "tile", imageTileScale: .5 });
  });
});
