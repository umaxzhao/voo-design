import { describe, expect, it } from "vitest";

import {
  textOverlayMaxHeight,
  textOverlayShift,
} from "../../src/canvas/editor/text_overlay_visibility.js";

describe("text overlay visibility", () => {
  const viewport = { visibleTop: 0, visibleBottom: 400 };

  it("leaves a textarea that already fits alone", () => {
    expect(textOverlayShift({ top: 100, bottom: 160, ...viewport })).toBe(0);
    expect(textOverlayShift({ top: 320, bottom: 390, ...viewport })).toBe(0);
  });

  it("lifts a textarea that the keyboard covers by the overlap plus margin", () => {
    expect(textOverlayShift({ top: 300, bottom: 460, ...viewport })).toBe(68);
    expect(textOverlayShift({ top: 380, bottom: 420, ...viewport })).toBe(28);
  });

  it("never pushes the textarea past the top of the visible area", () => {
    // Taller than the visible area: align its top to the margin instead of
    // trying to fit the whole box below the keyboard.
    expect(textOverlayShift({ top: 50, bottom: 700, ...viewport })).toBe(42);
    expect(textOverlayShift({ top: 0, bottom: 700, ...viewport })).toBe(0);
  });

  it("honours a non-zero visual viewport offset", () => {
    expect(
      textOverlayShift({ top: 200, bottom: 300, visibleTop: 120, visibleBottom: 280 }),
    ).toBe(28);
  });

  it("ignores malformed geometry", () => {
    expect(textOverlayShift({ top: NaN, bottom: 10, ...viewport })).toBe(0);
    expect(textOverlayShift(undefined)).toBe(0);
  });

  it("caps the textarea height to the visible area with a one-line floor", () => {
    expect(textOverlayMaxHeight({ ...viewport, lineHeight: 20 })).toBe(384);
    expect(
      textOverlayMaxHeight({ visibleTop: 100, visibleBottom: 140, lineHeight: 20 }),
    ).toBe(24);
    expect(textOverlayMaxHeight({ visibleTop: 0, visibleBottom: 0, lineHeight: 20 })).toBeNull();
  });
});
