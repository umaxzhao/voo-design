import { describe, expect, it } from "vitest";
import {
  boundedCanvasSize,
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from "../../src/canvas/editor/canvas_backing_store.js";

describe("live canvas backing store bounds", () => {
  it("keeps an ordinary viewport at its device pixel size", () => {
    expect(boundedCanvasSize(1440, 1000, 1))
      .toEqual({ width: 1440, height: 1000, cssWidth: 1440, cssHeight: 1000 });
    expect(boundedCanvasSize(1440, 1000, 2))
      .toEqual({ width: 2880, height: 2000, cssWidth: 1440, cssHeight: 1000 });
  });

  it("never approaches the observed 2^25 clamp", () => {
    const huge = boundedCanvasSize(1436, 33_554_432, 2);
    expect(huge.height).toBeLessThanOrEqual(MAX_CANVAS_DIMENSION);
    expect(huge.width * huge.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(huge.width * huge.height).toBeLessThan(2 ** 25 / 2);
    // CSS and backing store stay at the same device-pixel ratio (no stretching).
    expect(huge.cssHeight * 2).toBeCloseTo(huge.height, 0);
    expect(huge.cssWidth * 2).toBeCloseTo(huge.width, 0);
  });

  it("preserves the aspect ratio when the pixel cap applies", () => {
    const size = boundedCanvasSize(8000, 8000, 1);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(Math.abs(size.width / size.height - 1)).toBeLessThan(0.01);
  });

  it("falls back for missing or invalid inputs", () => {
    expect(boundedCanvasSize(undefined, null, 0)).toMatchObject({ width: 1, height: 1 });
    expect(boundedCanvasSize(-10, NaN, -3)).toMatchObject({ width: 1, height: 1 });
  });
});
