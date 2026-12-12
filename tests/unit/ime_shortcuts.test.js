import { describe, expect, it, vi } from "vitest";
import { handleOverlayShortcut } from "../../src/canvas/editor-shortcut-target.js";

const event = (overrides = {}) => ({
  code: "KeyK",
  key: "k",
  metaKey: true,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  preventDefault: vi.fn(),
  stopImmediatePropagation: vi.fn(),
  target: null,
  ...overrides,
});

describe("IME composition and shortcuts", () => {
  it("ignores ⌘K while the IME is composing", () => {
    const onToggleCommandPalette = vi.fn();
    const handled = handleOverlayShortcut(event({ isComposing: true }), { onToggleCommandPalette, modalOpen: false });
    expect(handled).toBeFalsy();
    expect(onToggleCommandPalette).not.toHaveBeenCalled();
  });

  it("runs ⌘K outside composition", () => {
    const onToggleCommandPalette = vi.fn();
    const handled = handleOverlayShortcut(event(), { onToggleCommandPalette, modalOpen: false });
    expect(handled).toBe(true);
    expect(onToggleCommandPalette).toHaveBeenCalledTimes(1);
  });
});
