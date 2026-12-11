// The Layers/Assets switch is a tablist: one tab stop, arrows move the
// selection, Home and End jump to the ends (the ARIA tabs pattern).
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LAYERS_PANEL_TABS,
  handleLayersTabKeyDown,
  layersTabForKey,
} from "../../src/canvas/components/editor_layers_tabs.js";
import EditorLayersHeader from "../../src/canvas/components/editor_layers_header.jsx";

const model = {
  t: (key) => key,
  objects: [],
  onSelect: () => {},
  onToggle: () => {},
  onRemove: () => {},
  panelTab: "layers",
  setPanelTab: () => {},
  setShowSearch: () => {},
  searchInputRef: { current: null },
  setSearch: () => {},
  showSearch: false,
  search: "",
  onToggleSide: null,
  onClosePanels: null,
  onMobileToggleExpanded: null,
  mobileExpanded: false,
  listRef: { current: null },
};

const tabTag = (html, id) =>
  new RegExp(`<button[^>]*data-testid="editor-layers-tab-${id}"[^>]*>`).exec(html)?.[0] ?? "";

describe("layers panel tabs", () => {
  it("moves between the two tabs with arrows and wraps", () => {
    expect(LAYERS_PANEL_TABS).toEqual(["layers", "assets"]);
    expect(layersTabForKey("layers", "ArrowRight")).toBe("assets");
    expect(layersTabForKey("assets", "ArrowRight")).toBe("layers");
    expect(layersTabForKey("layers", "ArrowLeft")).toBe("assets");
    expect(layersTabForKey("assets", "ArrowLeft")).toBe("layers");
  });

  it("jumps to the ends with Home and End and ignores other keys", () => {
    expect(layersTabForKey("assets", "Home")).toBe("layers");
    expect(layersTabForKey("layers", "End")).toBe("assets");
    expect(layersTabForKey("layers", "Enter")).toBe(null);
  });

  it("selects the next tab and focuses it", () => {
    const onSelect = vi.fn();
    const focus = vi.fn();
    const event = {
      key: "ArrowRight",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => [{ focus }, { focus }] },
    };
    expect(handleLayersTabKeyDown(event, { activeTab: "layers", onSelect })).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith("assets");
    expect(focus).toHaveBeenCalled();
  });

  it("keeps one tab stop on the selected tab", () => {
    const layers = renderToStaticMarkup(<EditorLayersHeader model={model} />);
    expect(tabTag(layers, "layers")).toContain('tabindex="0"');
    expect(tabTag(layers, "assets")).toContain('tabindex="-1"');
    const assets = renderToStaticMarkup(
      <EditorLayersHeader model={{ ...model, panelTab: "assets" }} />,
    );
    expect(tabTag(assets, "layers")).toContain('tabindex="-1"');
    expect(tabTag(assets, "assets")).toContain('tabindex="0"');
  });
});
