// Arrow keys belong to the Layers tree while it has focus: they move the
// row focus and selection, they do not nudge the artwork on the canvas.
// The editor's shortcut listener is a capture listener on window, so it
// runs before the tree's React handler; the target guard is the only place
// that can hand the key to the tree. Modified arrows keep their editor
// meaning (⌘/Ctrl+↑↓ reorders the stack), matching the tree's own split.
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";
import { shortcutTargetContext } from "../../src/canvas/editor-shortcut-target.js";

const _origHTMLElement = globalThis.HTMLElement;
beforeAll(() => {
  if (!globalThis.HTMLElement) globalThis.HTMLElement = class HTMLElement {};
});
afterAll(() => {
  if (_origHTMLElement === undefined) delete globalThis.HTMLElement;
  else globalThis.HTMLElement = _origHTMLElement;
});

/** A target whose closest() answers for the given selector tokens. */
function fakeTarget(...tokens) {
  const node = {
    tagName: "DIV",
    isContentEditable: false,
    closest(selector) {
      const parts = selector.split(",").map((part) => part.trim());
      return parts.some((part) => tokens.includes(part)) ? node : null;
    },
  };
  return node;
}

const layersList = () => fakeTarget("[data-layers-list]");

function keyEvent(overrides = {}) {
  return {
    key: "ArrowUp",
    code: "ArrowUp",
    target: layersList(),
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault: vi.fn(),
    ...overrides,
  };
}

function context() {
  return {
    engine: { getTool: () => "select", getSelected: () => null },
    toolRef: { current: "select" },
    modalOpen: false,
    currentCanvasType: "2d",
    onTool: vi.fn(),
  };
}

describe("layers tree arrow shortcut ownership", () => {
  it.each([
    ["ArrowUp", {}],
    ["ArrowDown", {}],
    ["ArrowLeft", {}],
    ["ArrowRight", {}],
    ["ArrowDown", { shiftKey: true }],
    ["Home", {}],
    ["End", {}],
    ["PageUp", {}],
    ["PageDown", {}],
  ])("leaves %s (with %o) inside the layers list to the tree", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).toBeNull();
    // Nobody in the shortcut stage may consume the key before the tree does.
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it.each([
    ["ArrowUp", { metaKey: true }],
    ["ArrowDown", { ctrlKey: true }],
  ])("keeps %s with a reorder modifier in the editor stage", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).not.toBeNull();
  });

  it("keeps plain arrows outside the layers list on the canvas", () => {
    const event = keyEvent({ target: fakeTarget() });
    expect(shortcutTargetContext(event, context())).not.toBeNull();
  });
});
