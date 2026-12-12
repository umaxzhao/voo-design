// Preset colour swatches are a 9-column grid: arrow keys move within it.
import { describe, expect, it } from "vitest";
import { nextSwatchIndex } from "../../src/canvas/color_picker/SwatchGrid.jsx";

describe("colour swatch grid keyboard", () => {
  it("moves by one horizontally and by a row vertically", () => {
    expect(nextSwatchIndex("ArrowRight", 0, 18)).toBe(1);
    expect(nextSwatchIndex("ArrowLeft", 0, 18)).toBe(17);
    expect(nextSwatchIndex("ArrowDown", 2, 18)).toBe(11);
    expect(nextSwatchIndex("ArrowUp", 11, 18)).toBe(2);
  });

  it("supports Home and End and keeps other keys in place", () => {
    expect(nextSwatchIndex("Home", 12, 18)).toBe(0);
    expect(nextSwatchIndex("End", 4, 18)).toBe(17);
    expect(nextSwatchIndex("Enter", 4, 18)).toBe(4);
    expect(nextSwatchIndex("ArrowRight", 0, 0)).toBe(-1);
  });
});
