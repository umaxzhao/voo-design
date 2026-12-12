// Paint-type tabs (Solid/Gradient/Image/Texture) follow the ARIA tabs pattern.
import { describe, expect, it } from "vitest";
import { nextPaintTypeIndex } from "../../src/canvas/color_picker/PickerHeader.jsx";

describe("paint type tabs keyboard", () => {
  it("moves with arrows and wraps", () => {
    expect(nextPaintTypeIndex("ArrowRight", 0, 4)).toBe(1);
    expect(nextPaintTypeIndex("ArrowLeft", 0, 4)).toBe(3);
    expect(nextPaintTypeIndex("ArrowDown", 2, 4)).toBe(3);
    expect(nextPaintTypeIndex("ArrowUp", 2, 4)).toBe(1);
  });

  it("supports Home and End and ignores other keys", () => {
    expect(nextPaintTypeIndex("Home", 2, 4)).toBe(0);
    expect(nextPaintTypeIndex("End", 1, 4)).toBe(3);
    expect(nextPaintTypeIndex("Enter", 1, 4)).toBeNull();
    expect(nextPaintTypeIndex("ArrowRight", 0, 0)).toBeNull();
  });
});
