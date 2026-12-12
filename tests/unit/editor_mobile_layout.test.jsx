import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { subscribeToNarrowViewport } from "../../src/canvas/use_is_narrow.js";
import { MOBILE_LAYOUT_MAX_WIDTH, MOBILE_LAYOUT_QUERY } from "../../src/shared/viewport_breakpoints.js";

describe("mobile editor layout", () => {
  it("updates the narrow hook when matchMedia changes", () => {
    let matches = false;
    const listeners = new Set();
    const media = {
      get matches() { return matches; },
      addEventListener: (_type, listener) => listeners.add(listener),
      removeEventListener: (_type, listener) => listeners.delete(listener),
    };
    const values = [];
    const unsubscribe = subscribeToNarrowViewport((value) => values.push(value), media);
    expect(values).toEqual([false]);
    matches = true;
    listeners.forEach((listener) => listener({ matches }));
    expect(values).toEqual([false, true]);
    unsubscribe();
    expect(listeners.size).toBe(0);
  });

  it("does not leave a 640px mobile cutoff anywhere in the CSS", () => {
    const files = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith(".css")) files.push(path);
      }
    };
    walk("src");
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.filter((file) => readFileSync(file, "utf8").includes("640px"));
    expect(offenders).toEqual([]);
  });

  it("routes the phone-width JS checks through the shared breakpoint", () => {
    for (const path of [
      "src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js",
      "src/canvas/components/welcome_dashboard/use_welcome_sidebar_state.js",
      "src/canvas/components/editor_properties/colour_swatch.jsx",
      "src/canvas/components/editor_layers_resize.jsx",
      "src/canvas/components/editor_contextual_taskbar.jsx",
    ]) {
      const source = readFileSync(path, "utf8");
      expect(source).toContain("MOBILE_LAYOUT");
      expect(source).not.toMatch(/innerWidth\s*[<>=]+\s*640|max-width:\s*640/);
    }
  });

  it("uses one 768px mobile cutoff in the layout CSS and the JS hooks", () => {
    const css = readFileSync("src/canvas/components/editor_mobile_layout.css", "utf8");
    const breakpoints = [...css.matchAll(/@media \(max-width: (\d+)px\)/g)].map((match) => Number(match[1]));
    expect(breakpoints.length).toBeGreaterThan(0);
    expect(new Set(breakpoints)).toEqual(new Set([MOBILE_LAYOUT_MAX_WIDTH]));
    expect(MOBILE_LAYOUT_QUERY).toBe("(max-width: 768px)");
    const narrow = readFileSync("src/canvas/use_is_narrow.js", "utf8");
    expect(narrow).toContain("MOBILE_LAYOUT_QUERY");
    const app = readFileSync("src/App.jsx", "utf8");
    expect(app).toContain("MOBILE_LAYOUT_QUERY");
    expect(app).not.toContain('"(max-width: 768px)"');
  });

  it("uses the desktop visibility signal to expand layers when properties are absent", async () => {
    const css = (readFileSync("src/canvas/components/editor_mobile_layout.css", "utf8") + readFileSync("src/canvas/components/editor_compact_layout.css", "utf8")).replace(/\s+/g, " ");
    expect(css).toContain(`max-width: ${MOBILE_LAYOUT_MAX_WIDTH}px`);
    expect(css).toContain("height: 55%");
    expect(css).toContain("height: calc(81.818% - var(--editor-mobile-panel-gap))");
    expect(css).toContain('data-properties-open="true"');
    expect(css).toContain("width: calc(100% - 2 * var(--editor-mobile-panel-gap))");
    expect(css).toContain("width: calc((100% - 3 * var(--editor-mobile-panel-gap)) * 8 / 17)");
    expect(css).toContain("width: calc((100% - 3 * var(--editor-mobile-panel-gap)) * 9 / 17)");
    expect(css).toContain("right: var(--editor-mobile-panel-gap)");
    expect(css).toContain("--editor-mobile-panel-gap: 0.375rem");
    expect(css).toContain("border-radius: 1rem");
    expect(css).toContain("transition: width 180ms ease, left 180ms ease, opacity 180ms ease");
    // Each mobile panel can collapse to a 4.5rem header independently.
    expect(css).toContain('[data-mobile-layers-expanded="false"] [data-testid="editor-layers-panel"]');
    expect(css).toContain('[data-mobile-properties-expanded="false"] [data-testid="editor-properties-panel"]');
    expect(css).toContain("height: 4.5rem");
    expect(css).toContain('[data-testid="editor-layers-tabs"]');
    expect(css).toContain('data-testid="editor-layers-panel"');
    expect(css).toContain('data-testid="editor-properties-panel"');
    const editor = await import("../../src/canvas/components/image_editor.jsx?raw");
    expect(editor.default).toContain("data-properties-open={propertiesOpen ? \"true\" : \"false\"}");
    expect(editor.default).toContain("backgroundSelected");
  });

  it("keeps title actions outside the horizontally scrollable tab strip on narrow screens", async () => {
    const titleBar = await import("../../src/app_title_bar.jsx?raw");
    const css = readFileSync("src/index.css", "utf8");
    expect(titleBar.default).toContain('data-testid="editor-top-bar-actions"');
    expect(titleBar.default).toContain('data-testid="editor-top-bar"');
    expect(css).toContain(".app-title-tabs {");
    expect(css).toContain("overflow-x: auto");
    expect(css).toContain(".app-title-actions {");
    expect(css).toContain(".app-title-brand-row {");
  });

  it("docks the bottom toolbar above the bottom panels only on narrow screens", () => {
    const css = (readFileSync("src/canvas/components/editor_mobile_layout.css", "utf8") + readFileSync("src/canvas/components/editor_compact_layout.css", "utf8")).replace(/\s+/g, " ");
    expect(css).toContain("--editor-mobile-zoom-bottom: calc(45% + 0.25rem)");
    expect(css).toContain("bottom: var(--editor-mobile-zoom-bottom)");
    expect(css).toContain('[data-testid="design-editor"].editor-narrow .viewport-tools');
  });

  it("keeps the desktop panel rules outside narrow media styling", () => {
    const css = (readFileSync("src/canvas/components/editor_mobile_layout.css", "utf8") + readFileSync("src/canvas/components/editor_compact_layout.css", "utf8")).replace(/\s+/g, " ");
    const desktopRules = css.slice(0, css.indexOf(`@media (max-width: ${MOBILE_LAYOUT_MAX_WIDTH}px)`));
    expect(desktopRules).not.toContain('[data-testid="editor-layers-panel"]');
    expect(desktopRules).not.toContain('[data-testid="editor-properties-panel"]');
    expect(css).not.toContain("@media (min-width");
    const editor = readFileSync("src/canvas/components/image_editor.jsx", "utf8");
    expect(editor).toContain("const isNarrow = narrowViewport;");
    expect(editor).not.toContain("editorWidth <= 768");
  });

  it("keeps desktop panels floating and uses Bot-first split-screen with hidden tools on mobile", async () => {
    const css = (readFileSync("src/canvas/components/editor_mobile_layout.css", "utf8") + readFileSync("src/canvas/components/editor_compact_layout.css", "utf8")).replace(/\s+/g, " ");
    expect(css).toContain('[data-testid="editor-workspace-layout"][data-mobile-bot-split="true"], [data-testid="editor-workspace-layout"][data-mobile-tools-open="true"] { flex-direction: column;');
    // The selection taskbar stays above the Bot split (one dock); the native
    // edit sheet still owns the screen and hides it.
    expect(css).not.toContain('[data-mobile-bot-split="true"] [data-testid="editor-contextual-taskbar"]');
    expect(css).toContain('[data-mobile-tools-open="true"] [data-testid="editor-contextual-taskbar"]');
    expect(css).toContain('[data-testid="mobile-split-handle"]');
    expect(css).toContain('[data-testid="editor-bottom-toolbar"]');
    const app = await import("../../src/App.jsx?raw");
    expect(app.default).toContain('data-mobile-bot-split={mobileBotSplit ? "true" : "false"}');
    expect(app.default).toContain('data-testid="mobile-split-handle"');
    expect(app.default).toContain('data-testid="mobile-tools-toggle"');
    expect(app.default).toContain("<MobileEditSheet onClose=");
    expect(app.default).toContain("<DesignBotDock");
    const properties = await import("../../src/canvas/components/editor_properties/index.jsx?raw");
    const layers = await import("../../src/canvas/components/editor_layers.jsx?raw");
    expect(properties.default).toContain("absolute ${sideClass} top-1/2");
    expect(layers.default).toContain("absolute ${sideClass} top-1/2");
  });
});
