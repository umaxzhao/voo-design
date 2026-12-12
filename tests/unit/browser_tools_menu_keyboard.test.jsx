// The browser drawer's "..." tools menu rendered role="menu" with two
// menuitem entries but owned no keys beyond a document-level Escape: opening
// it left focus on the trigger, arrows did nothing, Escape closed it without
// handing focus back, Tab left it open behind the focus, and choosing an entry
// dropped focus on <body>. It now uses the same editor_menu_navigation helpers
// as the other menus.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Hook harness: while `active`, state, refs, effects and callbacks use plain
// slots so the menu's handlers can be invoked without a DOM renderer.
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
    useCallback: (fn) => (hooks.active ? fn : actual.useCallback(fn, [])),
  };
});

import BrowserDrawerView from "../../src/canvas/components/browser_drawer/browser-drawer-view.jsx";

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

/** The menu surface: entries the shared navigation helper moves through. */
function fakeSurface(count = 2) {
  const items = Array.from({ length: count }, () => ({
    getClientRects: () => [{}],
    getAttribute: () => null,
    focus: vi.fn(),
  }));
  return {
    items,
    contains: (target) => items.includes(target),
    querySelectorAll: () => items,
    querySelector: (selector) =>
      String(selector).includes("menuitem") ? items[0] : null,
    ownerDocument: { activeElement: items[0] },
  };
}

function keyEvent(key, target) {
  return { key, target, preventDefault: vi.fn(), stopPropagation: vi.fn() };
}

function fakeModel(overrides = {}) {
  return {
    t: (key) => key,
    url: "https://example.test/",
    inputUrl: "https://example.test/",
    setInputUrl: vi.fn(),
    isLoading: false,
    isPicking: false,
    importStatus: null,
    setImportStatus: vi.fn(),
    showCustomHtml: false,
    setShowCustomHtml: vi.fn(),
    customHtml: "",
    setCustomHtml: vi.fn(),
    webviewRef: { current: null },
    iframeRef: { current: null },
    isElectron: false,
    handleUrlSubmit: vi.fn(),
    handleFrameLoad: vi.fn(),
    handleFrameError: vi.fn(),
    handleStartPick: vi.fn(),
    handleStopPick: vi.fn(),
    reload: vi.fn(),
    handleImportFullPage: vi.fn(),
    handleCaptureViewport: vi.fn(),
    handleImportCustomHtml: vi.fn(),
    ...overrides,
  };
}

describe("browser drawer tools menu keyboard ownership", () => {
  const listeners = {};

  beforeEach(() => {
    hooks.slots = [];
    hooks.refs = [];
    hooks.effects = [];
    for (const key of Object.keys(listeners)) delete listeners[key];
    globalThis.document = {
      addEventListener: (type, handler) => {
        listeners[type] = handler;
      },
      removeEventListener: (type) => {
        delete listeners[type];
      },
    };
  });

  afterEach(() => {
    hooks.active = false;
    delete globalThis.document;
  });

  /** Opens the menu through its trigger and binds its refs to fake surfaces. */
  function openMenu(model = fakeModel()) {
    hooks.active = true;
    hooks.cursor = 0;
    let tree;
    try {
      tree = BrowserDrawerView({ model, onClose: vi.fn() });
      const trigger = findAll(
        tree,
        (node) =>
          node.type === "button" &&
          node.props?.["aria-label"] === "browser.actions",
      )[0];
      expect(trigger, "the tools trigger renders").toBeDefined();
      trigger.props.onClick();
      hooks.cursor = 0;
      hooks.effects = [];
      tree = BrowserDrawerView({ model, onClose: vi.fn() });
    } finally {
      hooks.active = false;
    }
    const menu = findAll(tree, (node) => node.props?.role === "menu")[0];
    expect(menu, "the open menu renders a menu surface").toBeDefined();
    const triggerEl = findAll(
      tree,
      (node) =>
        node.type === "button" &&
        node.props?.["aria-label"] === "browser.actions",
    )[0];
    const surface = fakeSurface();
    const triggerSurface = {
      focus: vi.fn(),
      contains: () => false,
    };
    hooks.refs.forEach((ref) => {
      if (!ref) return;
      // React 18 keeps host refs on the element, not in props.
      if (menu.ref === ref) ref.current = surface;
      else if (triggerEl.ref === ref) ref.current = triggerSurface;
    });
    hooks.effects.forEach((effect) => effect());
    return { tree, menu, surface, trigger: triggerSurface };
  }

  it("moves focus into the menu when it opens", () => {
    const { surface } = openMenu();
    expect(surface.items[0].focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("keeps arrow, Home and End keys inside the menu", () => {
    const { surface } = openMenu();
    surface.items.forEach((item) => item.focus.mockClear());
    expect(listeners.keydown, "the open menu listens for keys").toBeTypeOf(
      "function",
    );

    const down = keyEvent("ArrowDown", surface.items[0]);
    listeners.keydown(down);
    expect(surface.items[1].focus).toHaveBeenCalledOnce();
    expect(down.preventDefault).toHaveBeenCalledOnce();
    expect(down.stopPropagation).toHaveBeenCalledOnce();

    surface.ownerDocument.activeElement = surface.items[1];
    const home = keyEvent("Home", surface.items[1]);
    listeners.keydown(home);
    expect(surface.items[0].focus).toHaveBeenCalledOnce();
    expect(home.preventDefault).toHaveBeenCalledOnce();

    // Focus outside the menu: the key is left to whatever owns it.
    const outside = keyEvent("ArrowDown", {});
    listeners.keydown(outside);
    expect(outside.preventDefault).not.toHaveBeenCalled();
  });

  it("closes on Escape and hands focus back to the trigger", () => {
    const { surface, trigger } = openMenu();
    const escape = keyEvent("Escape", surface.items[0]);
    listeners.keydown(escape);
    expect(hooks.slots[0]).toBe(false);
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    expect(escape.stopPropagation).toHaveBeenCalledOnce();
  });

  it("closes on Tab and lets the Tab move continue from the trigger", () => {
    const { surface, trigger } = openMenu();
    const tab = keyEvent("Tab", surface.items[0]);
    listeners.keydown(tab);
    expect(hooks.slots[0]).toBe(false);
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
    // Unlike Escape, the browser's own Tab move is the point.
    expect(tab.preventDefault).not.toHaveBeenCalled();
  });

  it("returns focus to the trigger after a choice instead of dropping it on body", () => {
    const setShowCustomHtml = vi.fn();
    const { tree, trigger } = openMenu(fakeModel({ setShowCustomHtml }));
    const item = findAll(
      tree,
      (node) => node.type === "button" && node.props?.role === "menuitem",
    )[0];
    expect(item, "the entry renders").toBeDefined();
    item.props.onClick();
    expect(setShowCustomHtml).toHaveBeenCalledOnce();
    expect(hooks.slots[0]).toBe(false);
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});
