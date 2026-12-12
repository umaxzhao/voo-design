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

  it("keeps the Layers rail while the comments inspector is open", () => {
    // Only the comments inspector needs its full column: it replaces the
    // Properties panel. Expanding Layers too leaves ~190px of canvas at
    // 769px, so the Layers side stays a pill and Fit keeps its rail inset.
    const { insets } = editorPanelLayout({
      stageWidth: 900,
      compactRail: true,
      commentsOpen: true,
    });
    expect(insets.left).toBe(COMPACT_RAIL_INSET);
    expect(insets.right).toBe(EDITOR_PANEL_INSET + ADD_CANVAS_ALLOWANCE);
  });

  it("mirrors the rail to the Layers side when the panels are swapped", () => {
    const { insets } = editorPanelLayout({
      stageWidth: 900,
      compactRail: true,
      commentsOpen: true,
      swapped: true,
    });
    expect(insets.left).toBe(EDITOR_PANEL_INSET + ADD_CANVAS_ALLOWANCE);
    expect(insets.right).toBe(COMPACT_RAIL_INSET);
  });

  it("reserves the inspector column for Fit while comments are open", () => {
    const insets = editorPageFitInsets({
      stageWidth: 900,
      compactRail: true,
      commentsOpen: true,
      layersPanelShown: true,
      propertiesOpen: true,
    });
    expect(insets.left).toBe(COMPACT_RAIL_INSET);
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

  it("moves the resting pills to the swapped edge with the panels", () => {
    // The rail CSS pins each pill to a side. A saved swap preference moves
    // the panels (and Fit mirrors the insets), so a pinned pill would leave
    // Layers and the comments column on the same edge and overlap them.
    const editor = readFileSync("src/canvas/components/image_editor.jsx", "utf8");
    expect(editor).toContain('data-swap-panels={swapPanels ? "true" : "false"}');
    const css = readFileSync("src/canvas/components/editor_compact_layout.css", "utf8")
      .replace(/\s+/g, " ");
    const block = (...needles) =>
      css.split("}").find((rule) => needles.every((needle) => rule.includes(needle))) || "";
    const layers = block('[data-swap-panels="true"]', '[data-testid="editor-layers-panel"]');
    expect(layers).toContain("right: 0.75rem");
    expect(layers).toContain("left: auto");
    const inspector = block('[data-swap-panels="true"]', '[data-testid="editor-properties-panel"]');
    expect(inspector).toContain("left: 0.75rem");
    expect(inspector).toContain("right: auto");
    const history = block('[data-swap-panels="true"]', '[data-testid="editor-history-panel"]');
    expect(history).toContain("left: 0.75rem");
    // Fit reserves the inspector column on the same edge the comments shell
    // takes, so the Layers pill must be on the other one.
    const { insets } = editorPanelLayout({
      stageWidth: 900,
      compactRail: true,
      commentsOpen: true,
      swapped: true,
    });
    expect(insets.left).toBe(EDITOR_PANEL_INSET + ADD_CANVAS_ALLOWANCE);
    expect(insets.right).toBe(COMPACT_RAIL_INSET);
  });

  it("opts only the comments inspector out of the rail, not Layers", () => {
    const css = readFileSync("src/canvas/components/editor_compact_layout.css", "utf8")
      .replace(/\s+/g, " ");
    // The drawer state must not switch the whole rail band off: that restored
    // the 256px Layers column beside the comments inspector.
    expect(css).not.toContain('.editor-compact-rail:not([data-comments-open="true"])');
    expect(css).toContain(
      '[data-testid="editor-properties-panel"]:not([data-rail-static="true"])',
    );
    expect(css).toContain(
      '[data-testid="editor-layers-panel"]:not([data-rail-static="true"]):is(:hover, :focus-within)',
    );
    // The comments shell is the panel that stays a pinned column.
    const comments = readFileSync(
      "src/canvas/components/editor_comments_panel.jsx",
      "utf8",
    );
    expect(comments).toContain("railStatic");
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
    expect(css).toContain('[data-testid="editor-layers-panel"]:not([data-rail-static="true"]):is(:hover, :focus-within)');
    expect(css).toContain('[data-testid="editor-properties-panel"]:not([data-rail-static="true"]):is(:hover, :focus-within)');
    expect(css).toContain("width: 16rem");
    // 12px is the on-ladder spelling of the old 0.875rem corner.
    expect(css).toContain("border-radius: 12px");
  });
});
