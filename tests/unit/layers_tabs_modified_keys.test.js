// The Layers/Assets tablist owns its plain navigation keys, but modified
// chords are not tab navigation: ⌘/Ctrl+Arrow belongs to the editor stage
// (the same split the layers tree uses), and Alt+Arrow keeps its browser
// meaning. The handler used to switch tabs for every chord, and the editor
// capture stage nudged the canvas for the same plain arrows because its
// guard only covered the layers list itself — one keypress switched the tab
// and moved the artwork. Both sides now split ownership the same way.
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";
import { handleLayersTabKeyDown } from "../../src/canvas/components/editor_layers_tabs.js";
import { shortcutTargetContext } from "../../src/canvas/editor-shortcut-target.js";

const _origHTMLElement = globalThis.HTMLElement;
beforeAll(() => {
  if (!globalThis.HTMLElement) globalThis.HTMLElement = class HTMLElement {};
});
afterAll(() => {
  if (_origHTMLElement === undefined) delete globalThis.HTMLElement;
  else globalThis.HTMLElement = _origHTMLElement;
});

function tabEvent(overrides = {}) {
  const focus = vi.fn();
  const event = {
    key: "ArrowRight",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault: vi.fn(),
    currentTarget: { querySelectorAll: () => [{ focus }, { focus }] },
    ...overrides,
  };
  return { event, focus };
}

describe("layers panel tabs leave modified chords alone", () => {
  it.each([
    ["ArrowRight", { metaKey: true }],
    ["ArrowLeft", { ctrlKey: true }],
    ["Home", { metaKey: true }],
    ["End", { ctrlKey: true, altKey: true }],
    ["ArrowRight", { altKey: true }],
  ])("does not switch tabs for %s with %o", (key, modifiers) => {
    const onSelect = vi.fn();
    const { event } = tabEvent({ key, ...modifiers });
    expect(handleLayersTabKeyDown(event, { activeTab: "layers", onSelect })).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("still switches tabs on the plain keys", () => {
    const onSelect = vi.fn();
    const { event } = tabEvent();
    expect(handleLayersTabKeyDown(event, { activeTab: "layers", onSelect })).toBe(true);
    expect(onSelect).toHaveBeenCalledWith("assets");
  });
});

/** A target whose closest() answers for the given selector tokens. */
function fakeTarget(...tokens) {
  const node = {
    tagName: "BUTTON",
    isContentEditable: false,
    closest(selector) {
      const parts = selector.split(",").map((part) => part.trim());
      return parts.some((part) => tokens.includes(part)) ? node : null;
    },
  };
  return node;
}

function context() {
  return {
    engine: { getTool: () => "select", getSelected: () => null, getSelectedIds: () => ["a"] },
    toolRef: { current: "select" },
    modalOpen: false,
    currentCanvasType: "2d",
    onTool: vi.fn(),
  };
}

function keyEvent(overrides = {}) {
  return {
    key: "ArrowRight",
    code: "ArrowRight",
    target: fakeTarget('[role="tablist"]'),
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    preventDefault: vi.fn(),
    ...overrides,
  };
}

describe("editor stage leaves plain tablist navigation to the tablist", () => {
  it.each([
    ["ArrowRight", {}],
    ["ArrowLeft", { shiftKey: true }],
    ["Home", {}],
    ["End", {}],
  ])("stands down for plain %s with %o inside a tablist", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).toBeNull();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it.each([
    ["ArrowRight", { metaKey: true }],
    ["ArrowDown", { ctrlKey: true }],
  ])("keeps modified %s with %o in the editor stage", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).not.toBeNull();
  });

  it("keeps plain arrows outside a tablist on the canvas", () => {
    const event = keyEvent({ target: fakeTarget() });
    expect(shortcutTargetContext(event, context())).not.toBeNull();
  });
});
