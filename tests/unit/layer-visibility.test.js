import { describe, expect, it } from "vitest";
import { visibilityTogglePatch } from "../../src/canvas/editor/layer-visibility.js";

describe("selection visibility toggle", () => {
  it("hides a selection whose layers are all visible", () => {
    expect(visibilityTogglePatch([
      { id: "a", visible: true },
      { id: "b" },
    ])).toEqual({ visible: false });
  });

  it("shows the selection again when any layer is hidden", () => {
    expect(visibilityTogglePatch([
      { id: "a", visible: true },
      { id: "b", visible: false },
    ])).toEqual({ visible: true });
  });

  it("has nothing to toggle for an empty selection", () => {
    expect(visibilityTogglePatch([])).toBeNull();
    expect(visibilityTogglePatch(null)).toBeNull();
  });
});
