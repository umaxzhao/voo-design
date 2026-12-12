// The inspector's "+ Add" menu rendered role="menu" with menuitem entries but
// owned no keys beyond Escape: opening it left focus on the trigger, arrows did
// nothing, Escape closed it without handing focus back, and choosing an entry
// dropped focus on <body>. The other menus share editor_menu_navigation.js for
// exactly these keys; this menu now does too.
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

// The shared row skin is styling only; the menu's keys are what this covers.
vi.mock(
  "../../src/canvas/components/editor_properties/property_section.jsx",
  () => ({ sectionRowClass: "" }),
);

import PanelAddMenu from "../../src/canvas/components/editor_properties/panel_add_menu.jsx";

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
 * One fake surface stands in for every ref the menu keeps: the trigger's
 * focus is recorded here too, while `items` are the menu entries the shared
 * navigation helper moves through.
 */
function fakeSurface(count = 2) {
  const items = Array.from({ length: count }, () => ({
    getClientRects: () => [{}],
    getAttribute: () => null,
    focus: vi.fn(),
  }));
  const surface = {
    items,
    focus: vi.fn(),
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

describe("inspector add menu keyboard ownership", () => {
  const onSelect = vi.fn();

  beforeEach(() => {
    hooks.slots = [];
    hooks.refs = [];
    hooks.effects = [];
    onSelect.mockClear();
  });

  afterEach(() => {
    hooks.active = false;
  });

  /** Renders the open menu, binds its refs to a fake surface and runs effects. */
  function openMenu() {
    hooks.active = true;
    hooks.cursor = 0;
    hooks.slots = [true];
    let tree;
    try {
      tree = PanelAddMenu({
        items: [
          { key: "effects", label: "Effects", onSelect },
          { key: "export", label: "Export", onSelect },
        ],
      });
    } finally {
      hooks.active = false;
    }
    const menu = findAll(tree, (node) => node.props?.role === "menu")[0];
    expect(menu, "the open menu renders a menu surface").toBeDefined();
    const surface = fakeSurface();
    hooks.refs.forEach((ref) => {
      if (ref) ref.current = surface;
    });
    hooks.effects.forEach((effect) => effect());
    return { tree, menu, surface };
  }

  it("moves focus into the menu when it opens", () => {
    const { surface } = openMenu();
    expect(surface.items[0].focus).toHaveBeenCalledOnce();
  });

  it("keeps arrow, Home and End keys inside the menu", () => {
    const { menu, surface } = openMenu();
    surface.items.forEach((item) => item.focus.mockClear());

    const down = keyEvent("ArrowDown", surface.items[0]);
    menu.props.onKeyDown(down);
    expect(surface.items[1].focus).toHaveBeenCalledOnce();
    expect(down.preventDefault).toHaveBeenCalledOnce();
    expect(down.stopPropagation).toHaveBeenCalledOnce();

    surface.ownerDocument.activeElement = surface.items[1];
    const home = keyEvent("Home", surface.items[1]);
    menu.props.onKeyDown(home);
    expect(surface.items[0].focus).toHaveBeenCalledOnce();
    expect(home.preventDefault).toHaveBeenCalledOnce();

    // Focus outside the menu: the key is left to whatever owns it.
    const outside = keyEvent("ArrowDown", {});
    menu.props.onKeyDown(outside);
    expect(outside.preventDefault).not.toHaveBeenCalled();
  });

  it("closes on Escape and hands focus back to the trigger", () => {
    const { menu, surface } = openMenu();
    const escape = keyEvent("Escape", {});
    menu.props.onKeyDown(escape);
    expect(hooks.slots[0]).toBe(false);
    expect(surface.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    expect(escape.stopPropagation).toHaveBeenCalledOnce();
  });

  it("closes on Tab and lets the Tab move continue from the trigger", () => {
    const { menu, surface } = openMenu();
    const tab = keyEvent("Tab", {});
    menu.props.onKeyDown(tab);
    expect(hooks.slots[0]).toBe(false);
    expect(surface.focus).toHaveBeenCalledWith({ preventScroll: true });
    // Unlike Escape, the browser's own Tab move is the point.
    expect(tab.preventDefault).not.toHaveBeenCalled();
  });

  it("returns focus to the trigger after a choice instead of dropping it on body", () => {
    const { tree, surface } = openMenu();
    const item = findAll(
      tree,
      (node) => node.props?.["data-testid"] === "properties-add-effects",
    )[0];
    expect(item, "the entry renders").toBeDefined();
    item.props.onClick();
    expect(onSelect).toHaveBeenCalledOnce();
    expect(hooks.slots[0]).toBe(false);
    expect(surface.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});
