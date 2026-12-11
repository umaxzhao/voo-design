import { describe, expect, it } from "vitest";
import { parseValueInput, clampValue, snapToStep } from "../../src/canvas/editor/scrub_math.js";

const opacity = (raw, fallback = 50) => parseValueInput(raw, { step: 1, min: 0, max: 100, fallback });

describe("opacity field bounds", () => {
  it("clamps typed values to 0..100", () => {
    expect(opacity("0")).toBe(0);
    expect(opacity("100")).toBe(100);
    expect(opacity("-5")).toBe(0);
    expect(opacity("150")).toBe(100);
  });

  it("falls back for non-numeric or blank input", () => {
    expect(opacity("abc")).toBe(50);
    expect(opacity("")).toBe(50);
    expect(opacity("  ")).toBe(50);
    expect(opacity("12abc")).toBe(50);
  });

  it("snaps decimals to the step grid", () => {
    expect(opacity("50.4")).toBe(50);
    expect(opacity("50.6")).toBe(51);
    expect(snapToStep(0.30000000000000004, 0.1)).toBe(0.3);
  });

  it("keeps zero as a real value, not a missing one", () => {
    expect(clampValue(0, 0, 100)).toBe(0);
    expect(opacity("0", 77)).toBe(0);
  });
});
