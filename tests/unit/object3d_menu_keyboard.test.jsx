// The toolbar 3D-object menu listed role="menuitem" entries but owned no
// keys: arrows moved the canvas selection instead of the menu, Escape closed
// it without handing focus back to the trigger, and Tab walked focus out of
// the menu while it stayed open. The layer-row context menu, the canvas
// context menu, the tool family menus and the taskbar action menu already
// share editor_menu_navigation.js for exactly these keys; this menu now uses
// it too.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Hook harness: while `active`, state, refs and effects use plain slots so the
// menu's handlers can be invoked without a DOM.
const hooks = vi.hoisted(() => ({
  active: false,
  slots: [],
  cursor: 0,
  effects: [],
  refs: [],
}));

vi.mock("react", async (original) => {
  const actual = await original();
  return {
    ...actual,
    useState: (initial) => {
      if (!hooks.active) return actual.useState(initial);
      const index = hooks.cursor++;
      if (!(index in hooks.slots)) hooks.slots[index] = initial;
      const setter = (next) => {
        hooks.slots[index] =
          typeof next === "function" ? next(hooks.slots[index]) : next;
      };
      return [hooks.slots[index], setter];
    },
    useRef: (initial) => {
      if (!hooks.active) return actual.useRef(initial);
      const index = hooks.cursor++;
      if (!(index in hooks.refs)) hooks.refs[index] = { current: initial };
      return hooks.refs[index];
    },
    useEffect: (effect, deps) => {
      if (hooks.active) hooks.effects.push(effect);
      else actual.useEffect(effect, deps);
    },
  };
});

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

// The tooltip is a floating surface, not part of the menu's key handling.
vi.mock("../../src/canvas/components/editor_tooltip.jsx", () => ({
  default: ({ children }) => children,
}));

import EditorObject3dMenu from "../../src/canvas/components/editor_object3d_menu.jsx";

/** Depth-first collection of React elements matching a predicate. */
function findAll(node, predicate, found = []) {
  if (Array.isArray(node)) {
    node.forEach((child) => findAll(child, predicate, found));
    return found;
  }
  if (!node || typeof node !== "object") return found;
  if (predicate(node)) found.push(node);
  findAll(node.props?.children, predicate, found);
  return found;
}

const testIdOf = (id) => (node) => node.props?.["data-testid"] === id;

/**
 * One fake surface stands in for every ref the menu keeps: the trigger's
 * focus is recorded here too, while `items` are the menu entries the shared
 * navigation helper moves through.
 */
function fakeSurface(count = 3) {
  const items = Array.from({ length: count }, () => ({
    getClientRects: () => [{}],
    getAttribute: () => null,
    focus: vi.fn(),
  }));
  const focus = vi.fn();
  const surface = {
    items,
    focus,
    contains: (target) => items.includes(target),
    querySelectorAll: () => items,
    querySelector: (selector) =>
      String(selector).includes("menuitem") ? items[0] : null,
    ownerDocument: { activeElement: items[0] },
  };
  return surface;
}

function keyEvent(key, target) {
  return { key, target, preventDefault: vi.fn(), stopPropagation: vi.fn() };
}

describe("toolbar 3D object menu keyboard ownership", () => {
  let documentListeners;

  beforeEach(() => {
    hooks.slots = [];
    hooks.refs = [];
    hooks.effects = [];
    documentListeners = [];
    globalThis.document = {
      addEventListener: vi.fn((type, handler, capture) =>
        documentListeners.push({ type, handler, capture }),
      ),
      removeEventListener: vi.fn(),
    };
  });

  afterEach(() => {
    delete globalThis.document;
  });

  /** Renders the open menu, binds its refs to a fake surface and runs effects. */
  function openMenu() {
    hooks.active = true;
    hooks.cursor = 0;
    hooks.slots = [true];
    let tree;
    try {
      tree = EditorObject3dMenu({ onAdd: vi.fn() });
    } finally {
      hooks.active = false;
    }
    const menu = findAll(tree, (node) => node.props?.role === "menu")[0];
    expect(menu, "the open menu renders a menu surface").toBeDefined();
    const surface = fakeSurface();
    hooks.refs.forEach((ref) => {
      if (ref) ref.current = surface;
    });
    // Effects register the document listeners the keyboard path uses.
    hooks.effects.forEach((effect) => effect());
    const keydown = documentListeners.find(
      (listener) => listener.type === "keydown",
    );
    return { tree, menu, surface, keydown };
  }

  it("moves focus into the menu when it opens", () => {
    const { surface } = openMenu();
    expect(surface.items[0].focus).toHaveBeenCalledOnce();
  });

  it("keeps arrow, Home and End keys inside the menu instead of the canvas", () => {
    const { surface, keydown } = openMenu();
    expect(keydown, "an open menu listens for keys").toBeDefined();
    surface.items.forEach((item) => item.focus.mockClear());

    const down = keyEvent("ArrowDown", surface.items[0]);
    keydown.handler(down);
    expect(surface.items[1].focus).toHaveBeenCalledOnce();
    expect(down.preventDefault).toHaveBeenCalledOnce();
    expect(down.stopPropagation).toHaveBeenCalledOnce();

    surface.ownerDocument.activeElement = surface.items[0];
    const end = keyEvent("End", surface.items[0]);
    keydown.handler(end);
    expect(surface.items[2].focus).toHaveBeenCalledOnce();
    expect(end.preventDefault).toHaveBeenCalledOnce();

    // Focus outside the menu: the canvas keeps its arrow keys.
    const outside = keyEvent("ArrowDown", {});
    keydown.handler(outside);
    expect(outside.preventDefault).not.toHaveBeenCalled();
  });

  it("closes on Escape and hands focus back to the trigger", () => {
    const { surface, keydown } = openMenu();
    const escape = keyEvent("Escape", {});
    keydown.handler(escape);
    expect(hooks.slots[0]).toBe(false);
    expect(surface.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    expect(escape.stopPropagation).toHaveBeenCalledOnce();
  });

  it("closes on Tab, returns focus to the trigger and lets the Tab move continue", () => {
    const { surface, keydown } = openMenu();
    const tab = keyEvent("Tab", {});
    keydown.handler(tab);
    expect(hooks.slots[0]).toBe(false);
    expect(surface.focus).toHaveBeenCalledWith({ preventScroll: true });
    // Unlike Escape, the browser's own Tab move is the point.
    expect(tab.preventDefault).not.toHaveBeenCalled();
  });

  it("still closes on a pointer press outside the menu", () => {
    openMenu();
    const outside = documentListeners.find(
      (listener) => listener.type === "pointerdown",
    );
    expect(outside).toBeDefined();
    outside.handler({ target: {} });
    expect(hooks.slots[0]).toBe(false);
  });
});
