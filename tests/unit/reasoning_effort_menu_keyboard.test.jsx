// The composer's reasoning-effort selector rendered role="menu" with
// menuitemradio entries but owned no keys: opening it left focus on the
// trigger, arrows did nothing, Escape closed it without handing focus back,
// and choosing an effort dropped focus on <body>. The other menus share
// editor_menu_navigation.js for exactly these keys; this menu now does too.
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

import ReasoningEffortControl from "../../src/canvas/components/agent-panel/reasoning_effort_control.jsx";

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

/**
 * One fake surface stands in for the menu's ref: the trigger's focus is
 * recorded separately, while `items` are the entries the shared navigation
 * helper moves through.
 */
function fakeMenu(count = 4) {
  const items = Array.from({ length: count }, () => ({
    getClientRects: () => [{}],
    getAttribute: () => null,
    focus: vi.fn(),
  }));
  const menu = {
    items,
    contains: (target) => items.includes(target),
    querySelectorAll: () => items,
    querySelector: (selector) =>
      String(selector).includes("menuitem") ? items[0] : null,
    ownerDocument: { activeElement: items[0] },
  };
  return menu;
}

function keyEvent(key, target) {
  return { key, target, preventDefault: vi.fn(), stopPropagation: vi.fn() };
}

describe("reasoning effort menu keyboard ownership", () => {
  let documentListeners;

  beforeEach(() => {
    hooks.slots = [];
    hooks.refs = [];
    hooks.effects = [];
    documentListeners = [];
    globalThis.document = {
      addEventListener: vi.fn((type, handler) =>
        documentListeners.push({ type, handler }),
      ),
      removeEventListener: vi.fn(),
    };
  });

  afterEach(() => {
    delete globalThis.document;
  });

  /** Renders the open menu, binds its refs and runs the registered effects. */
  function openMenu() {
    hooks.active = true;
    hooks.cursor = 0;
    hooks.slots = [true, false, false];
    const onChange = vi.fn(() => Promise.resolve());
    let tree;
    try {
      tree = ReasoningEffortControl({
        efforts: ["low", "medium", "high"],
        value: "medium",
        onChange,
        t: (key) => key,
      });
    } finally {
      hooks.active = false;
    }
    const menu = findAll(tree, (node) => node.props?.role === "menu")[0];
    expect(menu, "the open menu renders a menu surface").toBeDefined();
    const surface = fakeMenu();
    const trigger = { focus: vi.fn() };
    const root = { contains: () => false };
    // Refs are created in source order (after the state slots): root, trigger, menu.
    const refs = hooks.refs.filter(Boolean);
    refs[0].current = root;
    refs[1].current = trigger;
    refs[2].current = surface;
    hooks.effects.forEach((effect) => effect());
    const keydown = documentListeners.find(
      (listener) => listener.type === "keydown",
    );
    return { tree, menu, surface, trigger, keydown, onChange };
  }

  it("moves focus into the menu when it opens", () => {
    const { surface } = openMenu();
    expect(surface.items[0].focus).toHaveBeenCalledOnce();
  });

  it("keeps arrow, Home and End keys inside the menu", () => {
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
    expect(surface.items[3].focus).toHaveBeenCalledOnce();
    expect(end.preventDefault).toHaveBeenCalledOnce();

    // Focus outside the menu: the composer keeps its arrow keys.
    const outside = keyEvent("ArrowDown", {});
    keydown.handler(outside);
    expect(outside.preventDefault).not.toHaveBeenCalled();
  });

  it("closes on Escape and hands focus back to the trigger", () => {
    const { trigger, keydown } = openMenu();
    const escape = keyEvent("Escape", {});
    keydown.handler(escape);
    expect(hooks.slots[0]).toBe(false);
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    expect(escape.stopPropagation).toHaveBeenCalledOnce();
  });

  it("closes on Tab, returns focus to the trigger and lets the Tab move continue", () => {
    const { trigger, keydown } = openMenu();
    const tab = keyEvent("Tab", {});
    keydown.handler(tab);
    expect(hooks.slots[0]).toBe(false);
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
    // Unlike Escape, the browser's own Tab move is the point.
    expect(tab.preventDefault).not.toHaveBeenCalled();
  });

  it("returns focus to the trigger after an effort is chosen", async () => {
    const { tree, trigger, onChange } = openMenu();
    const choice = findAll(
      tree,
      (node) =>
        node.props?.role === "menuitemradio" &&
        node.props?.["aria-checked"] === false,
    )[0];
    await choice.props.onClick();
    expect(onChange).toHaveBeenCalledOnce();
    expect(hooks.slots[0]).toBe(false);
    expect(trigger.focus).toHaveBeenCalledOnce();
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
