// The inspector's Design/Prototype/Code strip and the Layers/Assets strip are
// tablist/tab pairs, so the APG tabs pattern applies: one tab stop (roving
// tabindex), ArrowLeft/ArrowRight/Home/End move between tabs, and exactly one
// tab is selected whenever tabs exist. Two failures broke that contract:
// pressing ArrowRight on a focused tab nudged the selected artwork instead
// (the editor's capture-phase shortcut owns arrows before the strip sees
// them, and the strip had no handler at all), and switching to a layer that
// cannot use the open view left every tab aria-selected="false" while the
// Design content was shown.
import React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

import PropertiesPanelTabs from "../../src/canvas/components/editor_properties/properties_panel_tabs.jsx";
import EditorLayersHeader from "../../src/canvas/components/editor_layers_header.jsx";
import { shortcutTargetContext } from "../../src/canvas/editor-shortcut-target.js";

// shortcutTargetContext classifies targets by tag/type behind instanceof
// HTMLElement; shim it like editor_layer_focus.test.js so plain fake targets
// read as non-text elements in this node environment.
const originalHTMLElement = globalThis.HTMLElement;
beforeAll(() => {
  if (!globalThis.HTMLElement) globalThis.HTMLElement = class HTMLElement {};
});
afterAll(() => {
  if (originalHTMLElement === undefined) delete globalThis.HTMLElement;
  else globalThis.HTMLElement = originalHTMLElement;
});

const tabTags = (html) =>
  html.match(/<button\b[^>]*role="tab"[^>]*>/g) ?? [];

function findByRole(node, role) {
  if (!node || typeof node !== "object") return null;
  if (node.props?.role === role) return node;
  return (
    React.Children.toArray(node.props?.children)
      .map((child) => findByRole(child, role))
      .find(Boolean) ?? null
  );
}

const tabsProps = (overrides = {}) => ({
  canPrototype: true,
  canInspect: true,
  value: "properties",
  onChange: vi.fn(),
  t: (key) => key,
  ...overrides,
});

const renderTabs = (overrides) =>
  renderToStaticMarkup(<PropertiesPanelTabs {...tabsProps(overrides)} />);

describe("inspector panel tabs", () => {
  it("keeps a single roving tab stop on the selected tab", () => {
    const tags = tabTags(renderTabs());
    expect(tags).toHaveLength(3);
    const tabbable = tags.filter((tag) => tag.includes('tabindex="0"'));
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toContain('data-testid="editor-panel-tab-design"');
    expect(tags.filter((tag) => tag.includes('tabindex="-1"'))).toHaveLength(2);
  });

  it("selects the Design tab when the open view no longer exists", () => {
    // Prototype was open, then a layer without prototype support is selected:
    // the Design content shows, so Design must be the selected tab.
    const html = renderTabs({ value: "prototype", canPrototype: false });
    const tags = tabTags(html);
    expect(tags).toHaveLength(2);
    expect(tags.filter((tag) => tag.includes('aria-selected="true"'))).toHaveLength(1);
    const design = tags.find((tag) => tag.includes('data-testid="editor-panel-tab-design"'));
    expect(design).toContain('aria-selected="true"');
    expect(design).toContain('tabindex="0"');
    expect(html).toContain("translateX(0%)");
  });

  it.each([
    ["ArrowRight", "prototype", 1],
    ["ArrowLeft", "code", 2],
    ["Home", "properties", 0],
    ["End", "code", 2],
  ])("moves selection and focus on %s", (key, view, focusIndex) => {
    const onChange = vi.fn();
    const tree = PropertiesPanelTabs(tabsProps({ onChange }));
    const tablist = findByRole(tree, "tablist");
    expect(typeof tablist.props.onKeyDown).toBe("function");
    const focuses = [vi.fn(), vi.fn(), vi.fn()];
    tablist.props.onKeyDown({
      key,
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => focuses.map((focus) => ({ focus })) },
    });
    expect(onChange).toHaveBeenCalledWith(view);
    expect(focuses[focusIndex]).toHaveBeenCalledOnce();
  });

  it("ignores non-navigation keys", () => {
    const onChange = vi.fn();
    const tree = PropertiesPanelTabs(tabsProps({ onChange }));
    const tablist = findByRole(tree, "tablist");
    tablist.props.onKeyDown({
      key: "Enter",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => [] },
    });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("layers panel tabs", () => {
  const model = (overrides = {}) => ({
    objects: [],
    onSelect: vi.fn(),
    onToggle: vi.fn(),
    onRemove: vi.fn(),
    t: (key) => key,
    panelTab: "layers",
    setPanelTab: vi.fn(),
    setShowSearch: vi.fn(),
    searchInputRef: { current: null },
    setSearch: vi.fn(),
    showSearch: false,
    search: "",
    onToggleSide: null,
    onClosePanels: null,
    onMobileToggleExpanded: null,
    mobileExpanded: false,
    listRef: { current: null },
    ...overrides,
  });

  it("keeps a single roving tab stop on the selected tab", () => {
    const html = renderToStaticMarkup(<EditorLayersHeader model={model()} />);
    const tags = tabTags(html);
    expect(tags).toHaveLength(2);
    const tabbable = tags.filter((tag) => tag.includes('tabindex="0"'));
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toContain('data-testid="editor-layers-tab-layers"');
  });

  it("moves to the Assets tab on ArrowRight", () => {
    const setPanelTab = vi.fn();
    const tree = EditorLayersHeader({ model: model({ setPanelTab }) });
    const tablist = findByRole(tree, "tablist");
    expect(typeof tablist.props.onKeyDown).toBe("function");
    const focuses = [vi.fn(), vi.fn()];
    tablist.props.onKeyDown({
      key: "ArrowRight",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => focuses.map((focus) => ({ focus })) },
    });
    expect(setPanelTab).toHaveBeenCalledWith("assets");
    expect(focuses[1]).toHaveBeenCalledOnce();
  });
});

// Minimal DOM/context fakes for shortcutTargetContext, following
// editor_layer_focus.test.js: closest() matches against a fixed selector set.
function fakeElement(matched = []) {
  const el = {
    tagName: "BUTTON",
    isContentEditable: false,
    type: undefined,
    closest(sel) {
      const parts = sel.split(",").map((part) => part.trim());
      return parts.some((part) => matched.includes(part)) ? el : null;
    },
  };
  return el;
}

function fakeContext() {
  return {
    engine: { getTool: () => "select", getSelected: () => null },
    toolRef: { current: "select" },
    modalOpen: false,
    currentCanvasType: "2d",
    onTool: vi.fn(),
  };
}

const fakeKey = (target, over = {}) => ({
  code: "ArrowRight",
  key: "ArrowRight",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  target,
  preventDefault: vi.fn(),
  ...over,
});

describe("editor shortcut ownership inside tablists", () => {
  it("leaves plain arrow keys to the focused tablist instead of nudging artwork", () => {
    const target = fakeElement(['[role="tablist"]']);
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]) {
      expect(shortcutTargetContext(fakeKey(target, { key, code: key }), fakeContext())).toBeNull();
    }
  });

  it("still passes modified combos through inside a tablist", () => {
    const target = fakeElement(['[role="tablist"]']);
    expect(
      shortcutTargetContext(fakeKey(target, { ctrlKey: true }), fakeContext()),
    ).not.toBeNull();
  });

  it("keeps arrow nudging available on the canvas", () => {
    const target = fakeElement([]);
    expect(shortcutTargetContext(fakeKey(target), fakeContext())).not.toBeNull();
  });
});
