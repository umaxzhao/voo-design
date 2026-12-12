import { afterEach, describe, expect, it, vi } from "vitest";
import { TOOL, TOOL_KEYS } from "../../src/canvas/editor/editor_constants.js";
import { resolveToolFamilyKeyAction } from "../../src/canvas/use_editor_shortcuts.js";
import { handleModifierShortcut } from "../../src/canvas/editor-shortcut-modifiers.js";
import { DESIGN_SHORTCUT_GROUPS } from "../../src/shared/editor-shortcut-catalog.js";
import en from "../../src/shared/i18n/extended-en.js";
import zh from "../../src/shared/i18n/extended-zh.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function copyChord(overrides = {}) {
  return {
    code: "KeyC",
    key: "C",
    metaKey: true,
    ctrlKey: false,
    shiftKey: true,
    altKey: false,
    isComposing: false,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    ...overrides,
  };
}

describe("tools audit: keyboard tool routing", () => {
  it("routes each documented single-key tool shortcut to the engine tool id", () => {
    const expected = {
      KeyV: TOOL.SELECT,
      KeyF: TOOL.FRAME,
      KeyQ: TOOL.PERSPECTIVE,
      KeyM: TOOL.MARQUEE,
      KeyZ: TOOL.REGION,
      KeyW: TOOL.WAND,
      KeyB: TOOL.BRUSH,
      KeyE: TOOL.ERASER,
      KeyJ: TOOL.HEALING,
      KeyL: TOOL.LASSO,
      KeyR: TOOL.RECT,
      KeyO: TOOL.ELLIPSE,
      KeyP: TOOL.PEN,
      KeyT: TOOL.TEXT,
      KeyG: TOOL.FILL,
      KeyC: TOOL.CROP,
      KeyI: TOOL.DROPPER,
      KeyH: TOOL.HAND,
    };
    for (const [code, tool] of Object.entries(expected)) {
      expect(TOOL_KEYS[code], code).toBe(tool);
    }
  });

  it("opens a family menu on keydown and releases it on matching keyup", () => {
    const down = resolveToolFamilyKeyAction({ phase: "keydown", code: "KeyB" });
    expect(down?.type).toBe("openPie");
    expect(down?.family.id).toBe("brush");
    expect(down?.family.items.map((item) => item.id)).toContain("normal");
    expect(
      resolveToolFamilyKeyAction({
        phase: "keyup",
        code: "KeyB",
        pressedCode: "KeyB",
      })?.type,
    ).toBe("pieRelease");
  });

  it("does not divert modified shortcut chords into a tool family", () => {
    expect(
      resolveToolFamilyKeyAction({
        phase: "keydown",
        code: "KeyB",
        metaKey: true,
      }),
    ).toBeNull();
  });
});

describe("copy as PNG (Figma Shift+Cmd+C)", () => {
  it.each([
    ["Control", { ctrlKey: true, metaKey: false }],
    ["Meta", { metaKey: true }],
  ])(
    "routes %s+Shift+C to the PNG copy instead of the layer copy",
    (_name, modifiers) => {
      vi.stubGlobal("window", { getSelection: () => null });
      const onCopyAsPng = vi.fn();
      const engine = { copy: vi.fn() };
      const event = copyChord(modifiers);

      const handled = handleModifierShortcut(event, { engine, onCopyAsPng });

      expect(handled).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(onCopyAsPng).toHaveBeenCalledOnce();
      expect(engine.copy).not.toHaveBeenCalled();
    },
  );

  it("keeps plain Cmd/Ctrl+C as the layer copy", () => {
    vi.stubGlobal("window", { getSelection: () => null });
    const onCopyAsPng = vi.fn();
    const engine = { copy: vi.fn(), getSelected: () => ({ id: "a" }) };
    const event = copyChord({ shiftKey: false });

    handleModifierShortcut(event, { engine, onCopyAsPng });

    expect(engine.copy).toHaveBeenCalledOnce();
    expect(onCopyAsPng).not.toHaveBeenCalled();
  });

  it("documents the chord in the cheat sheet with both translations", () => {
    const editGroup = DESIGN_SHORTCUT_GROUPS.find((group) => group.id === "edit");
    const row = editGroup.shortcuts.find((shortcut) => shortcut.key === "⇧⌘C");

    expect(row).toBeDefined();
    expect(row.labelKey).toBe("editor.menu.copyPng");
    expect(en[row.labelKey]).toBeTruthy();
    expect(zh[row.labelKey]).toBeTruthy();
  });
});
