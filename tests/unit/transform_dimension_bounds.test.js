import { describe, expect, it } from "vitest";
import { dimensionFieldPatch } from "../../src/canvas/components/editor_properties/transform-field-patches.js";

const node = { id: "r", kind: "rect", x: 100, y: 100, width: 100, height: 50 };
const patch = (axis, value, options = {}) =>
  dimensionFieldPatch(node, axis, value, { anchor: "nw", lockRatio: false, ...options });

describe("dimension field bounds", () => {
  it("never writes a zero or negative size", () => {
    expect(patch("width", 0).width).toBe(1);
    expect(patch("width", -10).width).toBe(1);
    expect(patch("height", 0).height).toBe(1);
    expect(patch("height", -10).height).toBe(1);
  });

  it("keeps large values", () => {
    expect(patch("width", 1e9).width).toBe(1e9);
  });

  it("links the other axis when the ratio is locked", () => {
    expect(patch("width", 200, { lockRatio: true })).toMatchObject({ width: 200, height: 100 });
    expect(patch("height", 25, { lockRatio: true })).toMatchObject({ width: 50, height: 25 });
    expect(patch("width", 200, { lockRatio: true, anchor: "center" }).x).toBe(50);
  });
});
