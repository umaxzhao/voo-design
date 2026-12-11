import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { COMPACT_RAIL_QUERY, subscribeToCompactRail } from "../../src/canvas/use_is_compact_rail.js";
import {
  ADD_CANVAS_ALLOWANCE,
  COMPACT_RAIL_INSET,
  EDITOR_PANEL_INSET,
  editorPageFitInsets,
  editorPanelLayout,
  editorPanelVisibility,
} from "../../src/canvas/components/editor_panel_layout.js";
import { MOBILE_LAYOUT_MAX_WIDTH } from "../../src/shared/viewport_breakpoints.js";

describe("compact rail layout (tablet band)", () => {
  it("starts after the phone layout so the mobile drawer is never a pill", () => {
    // The image editor applies editor-narrow (<=768) and editor-compact-rail at
    // the same time when the bands overlap; the rail CSS comes later, so the
    // phone bottom sheet collapses into a 12px grabber pill and its contents
    // are hidden. Keep the rail band strictly above the mobile cutoff.
    const min = Number(COMPACT_RAIL_QUERY.match(/min-width:\s*(\d+)px/)?.[1]);
    const max = Number(COMPACT_RAIL_QUERY.match(/max-width:\s*(\d+)px/)?.[1]);
    expect(min).toBe(MOBILE_LAYOUT_MAX_WIDTH + 1);
    expect(max).toBe(1023);
  });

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

  it("opens the full panel column while comments are open", () => {
    // The rail CSS only applies while comments are closed; opening the
    // comments drawer restores the regular floating columns. Fit must follow
    // that state instead of reserving two 44px pills under a 256px panel.
    const { insets } = editorPanelLayout({
      stageWidth: 900,
      compactRail: true,
      commentsOpen: true,
    });
    expect(insets.left).toBe(EDITOR_PANEL_INSET);
    expect(insets.right).toBe(ADD_CANVAS_ALLOWANCE);
  });

  it("reserves both full columns for Fit while comments are open", () => {
    const insets = editorPageFitInsets({
      stageWidth: 900,
      compactRail: true,
      commentsOpen: true,
      layersPanelShown: true,
      propertiesOpen: true,
    });
    expect(insets.left).toBe(EDITOR_PANEL_INSET);
    expect(insets.right).toBe(EDITOR_PANEL_INSET + ADD_CANVAS_ALLOWANCE);
  });

  it("fits the artboard with the rail insets, not the full inspector", () => {
    // The editor only puts the camera on the rail layout when the shared
    // camera hook knows the band: without it, Fit reserves two 256px panel
    // columns that are actually 44px pills and shrinks the artboard for no
    // reason at 769-1023px.
    const hook = readFileSync(
      "src/canvas/components/editor_hooks/use_editor_shared_camera.js",
      "utf8",
    );
    expect(hook).toContain("compactRail");
    const calls = [...hook.matchAll(/editorPanelLayout\(\{([\s\S]*?)\}\)/g)];
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call[1]).toContain("compactRail");
      // The rail band is inactive while the comments drawer is open.
      expect(call[1]).toContain("commentsOpen");
    }
    const editor = readFileSync("src/canvas/components/image_editor.jsx", "utf8");
    const start = editor.indexOf("useEditorSharedCamera({");
    const callSite = editor.slice(start, editor.indexOf("});", start));
    expect(callSite).toContain("compactRail");
    expect(callSite).toContain("commentsOpen");
    const fitStart = editor.indexOf("editorPageFitInsets({");
    const fitCall = editor.slice(fitStart, editor.indexOf("})", fitStart));
    expect(fitCall).toContain("commentsOpen");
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
