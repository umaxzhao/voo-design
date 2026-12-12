// The layer-row context menu handles arrows and Escape, but Tab used to
// walk focus through the menu items and then out of the portal while the
// menu stayed open — an orphaned floating menu the keyboard could no
// longer dismiss. Like the canvas context menu and FlatSelect, Tab now
// closes the menu and hands focus back to the invoker; the browser's own
// Tab then advances from there (no preventDefault), exactly as Escape's
// sibling helper leaves the key alone for other keys.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { closeMenuOnTab } from "../../src/canvas/components/editor_menu_navigation.js";

const tabEvent = (key = "Tab") => ({
  key,
  preventDefault: vi.fn(),
  stopPropagation: vi.fn(),
});

describe("layer context menu Tab ownership", () => {
  it("closes on Tab and returns focus to the invoker without preventing default", () => {
    const invoker = { focus: vi.fn() };
    const onClose = vi.fn();
    const event = tabEvent();
    expect(closeMenuOnTab(event, { onClose, returnFocusTo: invoker })).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    expect(invoker.focus).toHaveBeenCalledWith({ preventScroll: true });
    // The browser must still perform the Tab move, now starting from the
    // invoker it was just handed back to.
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  it("also closes on Shift+Tab (same key)", () => {
    const onClose = vi.fn();
    expect(closeMenuOnTab(tabEvent(), { onClose })).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves other keys to the menu", () => {
    const onClose = vi.fn();
    const invoker = { focus: vi.fn() };
    for (const key of ["Enter", "ArrowDown", "Escape", " "]) {
      expect(closeMenuOnTab(tabEvent(key), { onClose, returnFocusTo: invoker })).toBe(false);
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(invoker.focus).not.toHaveBeenCalled();
  });

  it("is safe without callbacks", () => {
    expect(closeMenuOnTab(tabEvent())).toBe(true);
    expect(closeMenuOnTab(tabEvent("Enter"))).toBe(false);
    expect(closeMenuOnTab(null)).toBe(false);
  });

  it("is wired into the layer context menu", () => {
    const source = readFileSync(
      "src/canvas/components/editor_layer_context_menu.jsx",
      "utf8",
    );
    expect(source).toContain("closeMenuOnTab");
    expect(source).toMatch(/closeMenuOnTab\(event/);
  });
});
