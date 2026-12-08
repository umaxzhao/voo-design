import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { subscribeToCompactRail } from "../../src/canvas/use_is_compact_rail.js";
import {
  COMPACT_RAIL_INSET,
  editorPanelLayout,
  editorPanelVisibility,
} from "../../src/canvas/components/editor_panel_layout.js";

describe("compact rail layout (641-1023px)", () => {
  it("tracks the in-between viewport band", () => {
    let matches = false;
    const listeners = new Set();
    const media = {
      get matches() { return matches; },
      addEventListener: (_type, listener) => listeners.add(listener),
      removeEventListener: (_type, listener) => listeners.delete(listener),
    };
    const values = [];
    const unsubscribe = subscribeToCompactRail((value) => values.push(value), media);
    expect(values).toEqual([false]);
    matches = true;
    listeners.forEach((listener) => listener({ matches }));
    expect(values).toEqual([false, true]);
    unsubscribe();
    expect(listeners.size).toBe(0);
  });

  it("keeps the artboard clear of only the two slim rails", () => {
    const { wide, insets } = editorPanelLayout({ stageWidth: 800, compactRail: true });
    expect(wide).toBe(false);
    expect(insets.left).toBe(COMPACT_RAIL_INSET);
    expect(insets.right).toBe(COMPACT_RAIL_INSET);
    // A full inspector inset would be several hundred pixels per side.
    expect(insets.left).toBeLessThan(80);
  });

  it("renders Layers as well as the inspector in the rail band", () => {
    const shown = editorPanelVisibility({
      multi: false,
      wide: false,
      wideLayersRail: false,
      editorWidth: 800,
      propertiesOpen: true,
      historyOpen: false,
      compactRail: true,
    });
    expect(shown.singlePanelColumn).toBe(false);
    expect(shown.layersPanelShown).toBe(true);
  });

  it("rests both edge panels as small grabber pills that expand on hover", () => {
    const css = readFileSync("src/canvas/components/editor_compact_layout.css", "utf8")
      .replace(/\s+/g, " ");
    expect(css).toContain(".editor-compact-rail");
    // The resting handle is a short bar, not a full-height rail with text.
    expect(css).toContain("width: 2.5rem");
    expect(css).toContain("height: 0.75rem");
    expect(css).toContain("border-radius: 999px");
    expect(css).not.toContain("writing-mode");
    expect(css).not.toContain("content: attr(data-rail-label)");
    // Hovering or focusing either pill opens its panel (focus covers touch and
    // the keyboard).
    expect(css).toContain('[data-testid="editor-layers-panel"]:is(:hover, :focus-within)');
    expect(css).toContain('[data-testid="editor-properties-panel"]:is(:hover, :focus-within)');
    expect(css).toContain("width: 16rem");
    expect(css).toContain("border-radius: 0.875rem");
  });
});
