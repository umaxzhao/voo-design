// Colour sliders are keyboard controls: arrows step, PageUp/Down jump, Home/End clamp.
import { describe, expect, it } from "vitest";
import { sliderKeyValue } from "../../src/canvas/color_picker/ColorSliderSurfaces.jsx";

describe("colour slider keyboard", () => {
  it("steps with arrows and clamps at the ends", () => {
    expect(sliderKeyValue("ArrowRight", 10, { min: 0, max: 100 })).toBe(11);
    expect(sliderKeyValue("ArrowUp", 10, { min: 0, max: 100 })).toBe(11);
    expect(sliderKeyValue("ArrowLeft", 10, { min: 0, max: 100 })).toBe(9);
    expect(sliderKeyValue("ArrowDown", 0, { min: 0, max: 100 })).toBe(0);
    expect(sliderKeyValue("ArrowRight", 100, { min: 0, max: 100 })).toBe(100);
  });

  it("supports Home/End and page jumps", () => {
    expect(sliderKeyValue("Home", 42, { min: 0, max: 360 })).toBe(0);
    expect(sliderKeyValue("End", 42, { min: 0, max: 360 })).toBe(360);
    expect(sliderKeyValue("PageUp", 42, { min: 0, max: 360 })).toBe(52);
    expect(sliderKeyValue("PageDown", 42, { min: 0, max: 360 })).toBe(32);
  });

  it("leaves other keys alone", () => {
    expect(sliderKeyValue("Enter", 42)).toBeNull();
    expect(sliderKeyValue("a", 42)).toBeNull();
  });
});
