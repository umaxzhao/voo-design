// The Layers search field is a text input, so an IME owns its keys while a
// composition is open: Enter confirms the candidate list and Escape cancels the
// composition. Both used to fall through to the field's own handler, which
// jumped focus to the tree on Enter and cleared the query (or closed the field)
// on Escape, so the half-composed search was lost.
import { describe, expect, it, vi } from "vitest";
import { handleLayersSearchKeyDown } from "../../src/canvas/components/editor_layers_search.js";

function keyEvent(overrides = {}) {
  const currentTarget = {
    focus: vi.fn(),
    closest: () => null,
  };
  return {
    key: "Enter",
    keyCode: 13,
    isComposing: false,
    nativeEvent: {},
    currentTarget,
    preventDefault: vi.fn(),
    ...overrides,
  };
}

function harness(search = "矩形") {
  const list = { focus: vi.fn() };
  return {
    list,
    setSearch: vi.fn(),
    setShowSearch: vi.fn(),
    listRef: { current: list },
    search,
  };
}

describe("layers search IME handling", () => {
  it("leaves Enter to the IME while composing", () => {
    for (const composing of [
      { isComposing: true },
      { nativeEvent: { isComposing: true } },
      { keyCode: 229 },
    ]) {
      const event = keyEvent(composing);
      const state = harness();
      expect(handleLayersSearchKeyDown(event, state), JSON.stringify(composing)).toBe(false);
      expect(event.preventDefault, JSON.stringify(composing)).not.toHaveBeenCalled();
      expect(state.list.focus, JSON.stringify(composing)).not.toHaveBeenCalled();
    }
  });

  it("leaves Escape to the IME while composing", () => {
    const event = keyEvent({ key: "Escape", isComposing: true });
    const state = harness();
    expect(handleLayersSearchKeyDown(event, state)).toBe(false);
    expect(state.setSearch).not.toHaveBeenCalled();
    expect(state.setShowSearch).not.toHaveBeenCalled();
    expect(state.list.focus).not.toHaveBeenCalled();
  });

  it("still jumps to the tree on a plain Enter", () => {
    const event = keyEvent();
    const state = harness();
    expect(handleLayersSearchKeyDown(event, state)).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(state.list.focus).toHaveBeenCalledTimes(1);
  });

  it("clears the query on Escape and closes an empty field", () => {
    const withQuery = harness("frame");
    expect(handleLayersSearchKeyDown(keyEvent({ key: "Escape" }), withQuery)).toBe(true);
    expect(withQuery.setSearch).toHaveBeenCalledWith("");
    expect(withQuery.setShowSearch).not.toHaveBeenCalled();

    const empty = harness("");
    expect(handleLayersSearchKeyDown(keyEvent({ key: "Escape" }), empty)).toBe(true);
    expect(empty.setShowSearch).toHaveBeenCalledWith(false);
    expect(empty.list.focus).toHaveBeenCalledTimes(1);
  });

  it("ignores keys that do not belong to the field", () => {
    const event = keyEvent({ key: "ArrowDown" });
    const state = harness();
    expect(handleLayersSearchKeyDown(event, state)).toBe(true);
    expect(state.list.focus).toHaveBeenCalledTimes(1);

    const other = keyEvent({ key: "a" });
    expect(handleLayersSearchKeyDown(other, harness())).toBe(false);
    expect(other.preventDefault).not.toHaveBeenCalled();
  });
});
