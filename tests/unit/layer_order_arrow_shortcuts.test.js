// ⌘/Ctrl+↑↓ reorder the layer stack (Figma): one step with the modifier,
// to the extreme with Alt added. Without the modifier stage owning these
// keys they fell through to the drawing stage and nudged the selection.
import { describe, expect, it, vi } from "vitest";
import { handleModifierShortcut } from "../../src/canvas/editor-shortcut-modifiers.js";
import { handleDrawingShortcut } from "../../src/canvas/editor-shortcut-drawing.js";
import { DESIGN_SHORTCUT_GROUPS } from "../../src/shared/editor-shortcut-catalog.js";

function keyEvent(overrides = {}) {
  return {
    code: "ArrowUp",
    key: "ArrowUp",
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    ...overrides,
  };
}

function mockEngine() {
  return {
    bringForward: vi.fn(),
    sendBackward: vi.fn(),
    bringToFront: vi.fn(),
    sendToBack: vi.fn(),
    getSelected: () => ({ id: "layer-1" }),
    getSelectedNodes: () => [{ id: "layer-1" }],
    moveNodesBy: vi.fn(),
  };
}

const context = (engine) => ({ engine, toolRef: { current: "select" } });

describe("layer order arrow shortcuts", () => {
  it("brings the selection forward one step on ⌘↑ and sends it back on ⌘↓", () => {
    const engine = mockEngine();
    const up = keyEvent();
    expect(handleModifierShortcut(up, context(engine))).toBe(true);
    expect(up.preventDefault).toHaveBeenCalled();
    expect(engine.bringForward).toHaveBeenCalledOnce();
    expect(engine.bringToFront).not.toHaveBeenCalled();

    const down = keyEvent({ code: "ArrowDown", key: "ArrowDown", ctrlKey: true, metaKey: false });
    expect(handleModifierShortcut(down, context(engine))).toBe(true);
    expect(engine.sendBackward).toHaveBeenCalledOnce();
    expect(engine.sendToBack).not.toHaveBeenCalled();
  });

  it("jumps to the extreme with ⌥⌘↑ / ⌥⌘↓", () => {
    const engine = mockEngine();
    expect(handleModifierShortcut(keyEvent({ altKey: true }), context(engine))).toBe(true);
    expect(engine.bringToFront).toHaveBeenCalledOnce();
    expect(engine.bringForward).not.toHaveBeenCalled();

    const down = keyEvent({ code: "ArrowDown", key: "ArrowDown", altKey: true });
    expect(handleModifierShortcut(down, context(engine))).toBe(true);
    expect(engine.sendToBack).toHaveBeenCalledOnce();
    expect(engine.sendBackward).not.toHaveBeenCalled();
  });

  it("leaves plain arrows to the nudge stage", () => {
    const engine = mockEngine();
    const plain = keyEvent({ metaKey: false });
    expect(handleModifierShortcut(plain, context(engine))).toBe(false);
    expect(engine.bringForward).not.toHaveBeenCalled();

    // And the drawing stage still nudges a plain arrow.
    const nudged = keyEvent({ metaKey: false });
    expect(handleDrawingShortcut(nudged, { ...context(engine), nudgedRef: { current: false } })).toBe(true);
    expect(engine.moveNodesBy).toHaveBeenCalledOnce();
  });

  it("documents the arrow bindings in the shortcut catalog edit group", () => {
    const edit = DESIGN_SHORTCUT_GROUPS.find((group) => group.id === "edit");
    const byLabel = new Map(edit.shortcuts.map((row) => [row.labelKey, row.key]));
    expect(byLabel.get("editor.shortcut.bringForward")).toContain("⌘↑");
    expect(byLabel.get("editor.shortcut.sendBackward")).toContain("⌘↓");
  });
});
