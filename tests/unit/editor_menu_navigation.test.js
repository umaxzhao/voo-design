import { describe, expect, it, vi } from "vitest";
import { closeMenuOnEscape, moveEditorMenuFocus } from "../../src/canvas/components/editor_menu_navigation.js";

function fixture() {
  const ownerDocument = { activeElement: null };
  const items = Array.from({ length: 4 }, (_, index) => ({
    getClientRects: () => index === 1 ? [] : [{}],
    getAttribute: () => index === 2 ? "true" : null,
    focus: vi.fn(() => { ownerDocument.activeElement = items[index]; }),
  }));
  const selectors = [];
  const menu = { ownerDocument, selectors, contains: (target) => items.includes(target), querySelectorAll: (selector) => { selectors.push(selector); return items; } };
  ownerDocument.activeElement = items[0];
  const event = (key, target = ownerDocument.activeElement) => ({ key, target, preventDefault: vi.fn(), stopPropagation: vi.fn() });
  return { items, menu, event, ownerDocument };
}

describe("editor menu keyboard ownership", () => {
  it("skips invisible and aria-disabled entries and wraps", () => {
    const { items, menu, event, ownerDocument } = fixture();
    const down = event("ArrowDown");
    expect(moveEditorMenuFocus(down, menu)).toBe(true);
    expect(ownerDocument.activeElement).toBe(items[3]);
    expect(down.preventDefault).toHaveBeenCalledOnce();
    expect(down.stopPropagation).toHaveBeenCalledOnce();
    moveEditorMenuFocus(event("ArrowDown"), menu);
    expect(ownerDocument.activeElement).toBe(items[0]);
    moveEditorMenuFocus(event("ArrowUp"), menu);
    expect(ownerDocument.activeElement).toBe(items[3]);
  });

  it("reveals the keyboard target without scrolling outer panels", () => {
    const { items, menu, event } = fixture();
    items[3].scrollIntoView = vi.fn();
    moveEditorMenuFocus(event("End"), menu);
    expect(items[3].focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(items[3].scrollIntoView).toHaveBeenCalledWith({
      block: "nearest", inline: "nearest", container: "nearest",
    });
  });

  it("can drive a plain button list with the same keys", () => {
    const { items, menu, event, ownerDocument } = fixture();
    expect(moveEditorMenuFocus(event("ArrowDown"), menu, "button:not(:disabled)")).toBe(true);
    expect(menu.selectors.at(-1)).toBe("button:not(:disabled)");
    expect(ownerDocument.activeElement).toBe(items[3]);
  });

  it("supports Home and End without invoking entries", () => {
    const { items, menu, event, ownerDocument } = fixture();
    moveEditorMenuFocus(event("End"), menu);
    expect(ownerDocument.activeElement).toBe(items[3]);
    moveEditorMenuFocus(event("Home"), menu);
    expect(ownerDocument.activeElement).toBe(items[0]);
  });

  it("wraps to the last entry with ArrowUp when no entry is focused", () => {
    const { items, menu, event, ownerDocument } = fixture();
    // Focus sat on a hidden entry (or was lost) while the menu stayed open.
    ownerDocument.activeElement = null;
    expect(moveEditorMenuFocus(event("ArrowUp", items[1]), menu)).toBe(true);
    expect(ownerDocument.activeElement).toBe(items[3]);
    ownerDocument.activeElement = null;
    moveEditorMenuFocus(event("ArrowDown", items[1]), menu);
    expect(ownerDocument.activeElement).toBe(items[0]);
  });

  it("closes on Escape and returns focus to the invoker", () => {
    const invoker = { focus: vi.fn() };
    const onClose = vi.fn();
    const keyEvent = (key) => ({ key, target: {}, preventDefault: vi.fn(), stopPropagation: vi.fn() });
    const escape = keyEvent("Escape");
    expect(closeMenuOnEscape(escape, { onClose, returnFocusTo: invoker })).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    expect(invoker.focus).toHaveBeenCalledOnce();
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    const enter = keyEvent("Enter");
    expect(closeMenuOnEscape(enter, { onClose, returnFocusTo: invoker })).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("does not intercept unrelated controls or activation keys", () => {
    const { items, menu, event } = fixture();
    expect(moveEditorMenuFocus(event("ArrowDown", {}), menu)).toBe(false);
    expect(moveEditorMenuFocus(event("Enter"), menu)).toBe(false);
    expect(moveEditorMenuFocus(event("Escape"), null)).toBe(false);
    expect(items.every(item => item.focus.mock.calls.length === 0)).toBe(true);
  });
});
