// Hex input feedback: valid shorthand expands, invalid text is flagged, empty is not an error.
import { describe, expect, it } from "vitest";
import { hexDraftState } from "../../src/canvas/components/editor_properties/paint_hex_field.jsx";

describe("hex field validation", () => {
  it("accepts shorthand, full and alpha hex", () => {
    expect(hexDraftState("abc")).toEqual({ hex: "#aabbcc", invalid: false });
    expect(hexDraftState("#A1B2C3")).toEqual({ hex: "#a1b2c3", invalid: false });
    expect(hexDraftState("#11223344")).toEqual({ hex: "#11223344", invalid: false });
  });

  it("flags invalid text and ignores empty text", () => {
    expect(hexDraftState("nope")).toEqual({ hex: null, invalid: true });
    expect(hexDraftState("#12")).toEqual({ hex: null, invalid: true });
    expect(hexDraftState("   ")).toEqual({ hex: null, invalid: false });
  });
});
