if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

vi.mock("../../src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js", () => ({
  useMobileQuickbarPortal: () => null,
}));

vi.mock("../../src/canvas/components/editor_hooks/use_unlimited_svg_command.js", () => ({
  useUnlimitedSvgCommand: () => ({ run: vi.fn(), running: false }),
}));

import EditorContextualTaskBar, {
  clampAiMenuLeft,
} from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import { AI_ACTION_IDS_BY_CONTEXT, AI_CONTEXT } from "../../src/canvas/editor/ai_toolbar_catalog.js";

const VIEWPORT = 390;
const MENU_WIDTH = 240;
const GUTTER = 8;

const renderBar = (props = {}) =>
  renderToStaticMarkup(
    <EditorContextualTaskBar
      selected={{ id: "txt-1", kind: "text" }}
      removeBackground={() => {}}
      onRepaint={() => {}}
      onOutpaint={() => {}}
      onUpscale={() => {}}
      onAutoEnhance={() => {}}
      onVectorize={() => {}}
      {...props}
    />,
  );

describe("390px contextual AI toolbar", () => {
  it.each([0, 10, 75, 150, 300, 380])(
    "keeps the AI menu inside the 390px viewport for trigger left %ipx",
    (triggerLeft) => {
      const offset = clampAiMenuLeft(triggerLeft, MENU_WIDTH, VIEWPORT);
      const menuLeft = triggerLeft + offset;
      expect(menuLeft).toBeGreaterThanOrEqual(GUTTER);
      expect(menuLeft + MENU_WIDTH).toBeLessThanOrEqual(VIEWPORT - GUTTER);
    },
  );

  it("leaves an already fitting menu in place and centres one wider than the viewport", () => {
    expect(clampAiMenuLeft(100, MENU_WIDTH, VIEWPORT)).toBe(0);
    const wide = clampAiMenuLeft(100, 500, VIEWPORT);
    expect(100 + wide).toBe(GUTTER);
    expect(100 + wide + (VIEWPORT - GUTTER * 2)).toBe(VIEWPORT - GUTTER);
  });

  it("uses the narrow-layout CSS that keeps the bar inside the viewport", () => {
    const compact = readFileSync(
      "src/canvas/components/editor_compact_layout.css",
      "utf8",
    );
    expect(compact).toContain("max-width: calc(100vw - 1.5rem) !important;");
    expect(compact).toContain("overflow: hidden;");
    expect(compact).toContain("flex-wrap: nowrap;");
    expect(compact).toContain("touch-action: manipulation;");
    expect(compact).toContain("width: 44px;");
    expect(compact).toContain("height: 44px;");
  });

  it("keeps every taskbar touch target at least 44px at narrow widths", () => {
    const targets = readFileSync(
      "src/canvas/components/editor_mobile_control_targets.css",
      "utf8",
    );
    expect(targets).toContain("@media (max-width: 768px)");
    expect(targets).toContain(
      '[data-testid="editor-contextual-taskbar"] button',
    );
    expect(targets).toContain("min-width: 48px !important;");
    expect(targets).toContain("min-height: 48px !important;");
    expect(targets).toContain(
      '[data-testid="editor-contextual-taskbar"] input:not([type="color"])',
    );
    expect(targets).toContain("min-height: 44px !important;");
    expect(targets).toContain("@media (max-width: 480px)");
    expect(targets).toContain('[data-testid="editor-taskbar-identity"]');

    const touch = readFileSync(
      "src/canvas/components/editor_touch_targets.css",
      "utf8",
    );
    expect(touch).toContain("@media (width <= 768px)");
    expect(touch).toContain('[data-editor-context-surface] [role="menuitem"]');
    expect(touch).toContain("min-height: 48px;");
  });

  it("renders a width-capped overflow lane with a viewport-sized AI menu", () => {
    const html = renderBar();
    expect(html).toContain("max-width:calc(100vw - 16px)");
    expect(html).toContain('data-testid="editor-taskbar-text-actions"');
    expect(html).toContain("overflow-hidden");
    expect(html).not.toContain("editor-taskbar-scroll-left");
    expect(html).not.toContain("editor-taskbar-scroll-right");
    expect(html).toContain("min-w-0");
    expect(html).toContain("w-60");
    expect(html).toContain('data-ai-menu-offset="0"');
    expect(MENU_WIDTH).toBeLessThan(VIEWPORT - 16);
  });

  it("exposes shortcut hints and aria-keyshortcuts for the AI menu keys", () => {
    const html = renderBar();
    expect(html).toContain('aria-keyshortcuts="ArrowDown ArrowUp Home End"');
    expect(html).toContain(
      'aria-keyshortcuts="ArrowDown ArrowUp Home End Escape"',
    );
    expect(html).toContain('data-testid="editor-taskbar-ai-keys"');
    expect(html).toContain("editor.taskbar.aiMenuKeys");
    expect(html.match(/role="menuitem"/g)?.length).toBe(
      AI_ACTION_IDS_BY_CONTEXT[AI_CONTEXT.TEXT].length + 2,
    );
    expect(html.match(/tabindex="-1"/g)?.length).toBe(
      AI_ACTION_IDS_BY_CONTEXT[AI_CONTEXT.TEXT].length + 2,
    );
  });

  it("renders one labelled group heading per context, including mask/clip", () => {
    const text = renderBar();
    expect(text).toContain('data-testid="editor-taskbar-ai-group-text"');

    const masked = renderBar({
      selected: { id: "txt-1", kind: "text", maskId: "mask-1" },
    });
    expect(masked).toContain('data-testid="editor-taskbar-ai-group-text"');
    expect(masked).toContain('data-testid="editor-taskbar-ai-group-mask"');
    expect(masked).toContain('data-ai-contexts="text mask"');
  });
});
