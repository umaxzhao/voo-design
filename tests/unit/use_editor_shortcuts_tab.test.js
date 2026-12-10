import { afterEach, describe, expect, it, vi } from "vitest";
import { useEditorShortcuts } from "../../src/canvas/use_editor_shortcuts.js";
import { DESIGN_SHORTCUT_GROUPS } from "../../src/shared/editor-shortcut-catalog.js";

const hooks = vi.hoisted(() => ({ effects: [] }));
vi.mock("react", () => ({
  useRef: (current) => ({ current }),
  useEffect: (effect) => hooks.effects.push(effect),
}));

afterEach(() => {
  hooks.effects = [];
  vi.unstubAllGlobals();
});

function mountShortcuts(onTogglePanels) {
  const listeners = new Map();
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("window", {
    innerWidth: 1000,
    innerHeight: 800,
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
  });
  vi.stubGlobal("document", { activeElement: { tagName: "BODY" } });
  useEditorShortcuts({ engine: null, onTogglePanels });
  const cleanups = hooks.effects.map((effect) => effect());
  return {
    dispatch(target, modifiers = {}) {
      const event = {
        key: "Tab",
        code: "Tab",
        target,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        isComposing: false,
        repeat: false,
        preventDefault: vi.fn(),
        stopImmediatePropagation: vi.fn(),
        ...modifiers,
      };
      listeners.get("keydown")?.(event);
      return event;
    },
    cleanup: () => cleanups.forEach((cleanup) => cleanup?.()),
  };
}

describe("editor keyboard ownership", () => {
  it("does not claim Tab from the canvas body", () => {
    const onTogglePanels = vi.fn();
    const shortcuts = mountShortcuts(onTogglePanels);
    const target = Object.assign(new HTMLElement(), { tagName: "BODY", closest: () => null });
    const event = shortcuts.dispatch(target);

    expect(onTogglePanels).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    shortcuts.cleanup();
  });

  it("keeps Shift+Tab as native backward focus movement", () => {
    const onTogglePanels = vi.fn();
    const shortcuts = mountShortcuts(onTogglePanels);
    const target = Object.assign(new HTMLElement(), { tagName: "BODY", closest: () => null });
    const event = shortcuts.dispatch(target, { shiftKey: true });

    expect(onTogglePanels).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    shortcuts.cleanup();
  });

  it("toggles the side panels with Cmd/Ctrl+backslash", () => {
    const onTogglePanels = vi.fn();
    const shortcuts = mountShortcuts(onTogglePanels);
    const target = Object.assign(new HTMLElement(), { tagName: "BODY", closest: () => null });
    const event = shortcuts.dispatch(target, { key: "\\", code: "Backslash", metaKey: true });

    expect(onTogglePanels).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopImmediatePropagation).toHaveBeenCalled();
    shortcuts.cleanup();
  });

  it("keeps Shift+Cmd+backslash for filling the foreground color", () => {
    const onTogglePanels = vi.fn();
    const shortcuts = mountShortcuts(onTogglePanels);
    const target = Object.assign(new HTMLElement(), { tagName: "BODY", closest: () => null });
    const event = shortcuts.dispatch(target, { key: "|", code: "Backslash", metaKey: true, shiftKey: true });

    expect(onTogglePanels).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    shortcuts.cleanup();
  });

  it("does not steal Cmd/Ctrl+backslash from text entry", () => {
    const onTogglePanels = vi.fn();
    const shortcuts = mountShortcuts(onTogglePanels);
    const target = Object.assign(new HTMLElement(), { tagName: "INPUT", type: "text", closest: () => null });
    const event = shortcuts.dispatch(target, { key: "\\", code: "Backslash", ctrlKey: true });

    expect(onTogglePanels).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    shortcuts.cleanup();
  });

  it("documents the panel toggle and the shifted foreground fill", () => {
    const viewGroup = DESIGN_SHORTCUT_GROUPS.find((group) => group.id === "view");
    const panelToggle = viewGroup.shortcuts.find((shortcut) => shortcut.labelKey === "editor.shortcut.togglePanels");
    const editGroup = DESIGN_SHORTCUT_GROUPS.find((group) => group.id === "edit");
    const fillForeground = editGroup.shortcuts.find((shortcut) => shortcut.labelKey === "editor.shortcut.fillForeground");
    const saveAndExit = editGroup.shortcuts.find((shortcut) => shortcut.labelKey === "editor.shortcut.saveAndExit");

    expect(panelToggle.key).toBe("⌘\\");
    expect(fillForeground.key).toBe("⇧⌘\\");
    expect(saveAndExit.key).toBe("⌃⌥⇧E");
  });
});
