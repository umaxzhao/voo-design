import { describe, expect, it } from "vitest";
import { autoScrollDelta } from "../../src/canvas/components/layer_drag_autoscroll.js";

const box = { top: 100, bottom: 500 };
describe("layer drag auto-scroll", () => {
  it("scrolls up near the top edge and down near the bottom edge", () => {
    expect(autoScrollDelta({ pointerY: 105, ...box })).toBe(-10);
    expect(autoScrollDelta({ pointerY: 495, ...box })).toBe(10);
  });

  it("does not scroll in the middle or exactly on the edge", () => {
    expect(autoScrollDelta({ pointerY: 300, ...box })).toBe(0);
    expect(autoScrollDelta({ pointerY: 128, ...box })).toBe(0);
    expect(autoScrollDelta({ pointerY: 472, ...box })).toBe(0);
  });

  it("accepts a custom edge and step", () => {
    expect(autoScrollDelta({ pointerY: 120, ...box, edge: 40, step: 4 })).toBe(-4);
    expect(autoScrollDelta({ pointerY: 480, ...box, edge: 40, step: 4 })).toBe(4);
  });
});
