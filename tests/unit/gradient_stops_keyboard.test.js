// Gradient stops are keyboard sliders: select with focus, move with arrows,
// clamp with Home/End, add and remove without a pointer.
import { describe, expect, it } from "vitest";
import { adjacentStopIndex, moveGradientStopPosition } from "../../src/canvas/color_picker/GradientStopsBar.jsx";

const stops = [
  { color: "#000000", opacity: 1, position: 0 },
  { color: "#ff0000", opacity: 1, position: 50 },
  { color: "#ffffff", opacity: 1, position: 100 },
];

describe("gradient stop keyboard", () => {
  it("moves one stop and clamps to 0..100", () => {
    expect(moveGradientStopPosition(stops, 1, 51)[1].position).toBe(51);
    expect(moveGradientStopPosition(stops, 1, -5)[1].position).toBe(0);
    expect(moveGradientStopPosition(stops, 1, 160)[1].position).toBe(100);
  });

  it("keeps the other stops untouched", () => {
    const next = moveGradientStopPosition(stops, 1, 70);
    expect(next[0]).toBe(stops[0]);
    expect(next[2]).toBe(stops[2]);
  });

  it("selects the adjacent stop and wraps", () => {
    expect(adjacentStopIndex(0, 3, 1)).toBe(1);
    expect(adjacentStopIndex(2, 3, 1)).toBe(0);
    expect(adjacentStopIndex(0, 3, -1)).toBe(2);
  });
});
