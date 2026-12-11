import { describe, expect, it, vi } from "vitest";
import { handleLayerRenameKeyDown } from "../../src/canvas/components/editor_layer_rename.js";

const event = (fields) => ({
  key: "Enter", keyCode: 13, isComposing: false, nativeEvent: {},
  currentTarget: { blur: vi.fn() }, ...fields,
});

describe("layer rename IME handling", () => {
  it("does not commit Enter while composing", () => {
    for (const composing of [
      { isComposing: true },
      { nativeEvent: { isComposing: true } },
      { keyCode: 229 },
    ]) {
      const e = event(composing);
      expect(handleLayerRenameKeyDown(e, { current: false })).toBe(false);
      expect(e.currentTarget.blur).not.toHaveBeenCalled();
    }
  });

  it("commits on Enter and cancels on Escape", () => {
    const enter = event({});
    expect(handleLayerRenameKeyDown(enter, { current: false })).toBe(true);
    expect(enter.currentTarget.blur).toHaveBeenCalledTimes(1);

    const cancelRef = { current: false };
    const escape = event({ key: "Escape" });
    expect(handleLayerRenameKeyDown(escape, cancelRef)).toBe(true);
    expect(cancelRef.current).toBe(true);
    expect(escape.currentTarget.blur).toHaveBeenCalledTimes(1);
  });
});
