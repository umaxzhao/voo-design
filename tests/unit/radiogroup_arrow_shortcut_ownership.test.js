// Arrow keys belong to a focused radiogroup: they move the checked radio and
// focus inside the group, they do not nudge the artwork on the canvas. The
// editor's shortcut listener is a capture listener on window, so it runs
// before the group's React handler; the target guard is the only place that
// can hand the key to the group. Modified arrows keep their editor meaning.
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
    tagName: "BUTTON",
    isContentEditable: false,
    closest(selector) {
      const parts = selector.split(",").map((part) => part.trim());
      return parts.some((part) => tokens.includes(part)) ? node : null;
    },
  };
  return node;
}

const radioGroup = () => fakeTarget('[role="radiogroup"]');

function keyEvent(overrides = {}) {
  return {
    key: "ArrowRight",
    code: "ArrowRight",
    target: radioGroup(),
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

describe("radiogroup arrow shortcut ownership", () => {
  it.each([
    ["ArrowRight", {}],
    ["ArrowLeft", {}],
    ["ArrowUp", {}],
    ["ArrowDown", {}],
    ["Home", {}],
    ["End", {}],
  ])("leaves %s (with %o) inside the radiogroup to the group", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).toBeNull();
    // Nobody in the shortcut stage may consume the key before the group does.
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it.each([
    ["ArrowRight", { metaKey: true }],
    ["ArrowDown", { ctrlKey: true }],
  ])("keeps %s with a modifier in the editor stage", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).not.toBeNull();
  });

  it("keeps plain arrows outside the radiogroup on the canvas", () => {
    const event = keyEvent({ target: fakeTarget() });
    expect(shortcutTargetContext(event, context())).not.toBeNull();
  });
});
