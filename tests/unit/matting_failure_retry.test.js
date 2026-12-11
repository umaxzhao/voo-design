import { describe, expect, it } from "vitest";
import { isMattingFailure } from "../../src/canvas/components/editor_hooks/raster-action-helpers.js";

describe("isMattingFailure", () => {
  it("recognises the cutout engine's failures", () => {
    expect(isMattingFailure(new Error("matting:localUnsupported"))).toBe(true);
    expect(isMattingFailure(Object.assign(new Error("x"), { code: "mattingNoBackend" }))).toBe(true);
    expect(isMattingFailure("matting:cancelled")).toBe(true);
  });

  it("leaves unrelated failures alone", () => {
    expect(isMattingFailure(new Error("bitmapMissing"))).toBe(false);
    expect(isMattingFailure(null)).toBe(false);
  });
});
