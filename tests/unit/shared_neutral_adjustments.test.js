import { describe, expect, it } from "vitest";
import {
  createDefaultAdjustments,
  getBaseDefaults,
  NEUTRAL_ADJUSTMENTS,
} from "../../src/canvas/editor/scene_doc_factory.js";

describe("shared neutral adjustments", () => {
  it("shares one deeply frozen default across base nodes", () => {
    const first = getBaseDefaults();
    const second = getBaseDefaults();
    expect(first.adjustments).toBe(NEUTRAL_ADJUSTMENTS);
    expect(second.adjustments).toBe(NEUTRAL_ADJUSTMENTS);
    expect(Object.isFrozen(NEUTRAL_ADJUSTMENTS)).toBe(true);
    expect(Object.isFrozen(NEUTRAL_ADJUSTMENTS.brightness)).toBe(true);
    expect(Object.isFrozen(NEUTRAL_ADJUSTMENTS.curves.r)).toBe(true);
  });

  it("still hands out independent mutable records from the factory", () => {
    const value = createDefaultAdjustments();
    expect(value).not.toBe(NEUTRAL_ADJUSTMENTS);
    value.brightness.value = 12;
    value.curves.r[0].x = 0.5;
    expect(NEUTRAL_ADJUSTMENTS.brightness.value).toBe(0);
    expect(NEUTRAL_ADJUSTMENTS.curves.r[0].x).toBe(0);
  });
});
