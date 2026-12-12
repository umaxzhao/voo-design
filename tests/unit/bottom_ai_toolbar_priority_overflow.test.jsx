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
  MAX_FACE_AI_ACTIONS,
  TASKBAR_ACTION_WIDTH,
  TASKBAR_TOUCH_ACTION_WIDTH,
  TASKBAR_TOUCH_TARGET_QUERY,
  quickAiActionLimit,
  quickAiItemWidth,
} from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import { MOBILE_LAYOUT_MAX_WIDTH } from "../../src/shared/viewport_breakpoints.js";
import {
  AI_ACTION_IDS_BY_CONTEXT,
  AI_ACTION_PURPOSE,
  AI_CONTEXT,
} from "../../src/canvas/editor/ai_toolbar_catalog.js";

describe("priority overflow", () => {
  it.each([
    [Number.NaN, 0],
    [-40, 0],
    [0, 0],
    [27, 0],
    [28, 1],
    [62, 2],
    [92, 3],
    [122, 3],
    [900, MAX_FACE_AI_ACTIONS],
  ])("fits %i px of quick AI actions as %i", (width, expected) => {
    expect(quickAiActionLimit(width)).toBe(expected);
  });

  it("reserves the 48px touch target wherever the CSS enforces it", () => {
    // editor_mobile_control_targets.css raises every taskbar control to 48px
    // on the phone layout and on coarse pointers. The quick-action limit has
    // to reserve that same width, or it over-fills the row in the 641-768px
    // band (phone CSS, desktop JS) and on tablets.
    expect(TASKBAR_TOUCH_TARGET_QUERY).toContain(`max-width: ${MOBILE_LAYOUT_MAX_WIDTH}px`);
    expect(TASKBAR_TOUCH_TARGET_QUERY).toContain("(hover: none) and (pointer: coarse)");
    expect(TASKBAR_TOUCH_ACTION_WIDTH).toBe(48);
    expect(TASKBAR_ACTION_WIDTH).toBe(28);
    expect(quickAiItemWidth(true)).toBe(48);
    expect(quickAiItemWidth(false)).toBe(28);
    const source = readFileSync(
      "src/canvas/components/editor_contextual_taskbar.jsx",
      "utf8",
    );
    expect(source).not.toMatch(/max-width:\s*640/);
    expect(source).toContain("TASKBAR_TOUCH_TARGET_QUERY");
  });

  it("never scrolls the action row and keeps no scroll controls", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar selected={{ id: "img-1", kind: "image" }} />,
    );
    expect(html).toContain("overflow-hidden");
    expect(html).not.toContain("overflow-x-auto");
    expect(html).not.toContain("editor-taskbar-scroll-left");
    expect(html).not.toContain("editor-taskbar-scroll-right");
    const source = readFileSync(
      "src/canvas/components/editor_contextual_taskbar.jsx",
      "utf8",
    );
    expect(source).toContain("quickAiActionLimit(");
    expect(source).toContain("lane.clientWidth - reserved");
    expect(source).toContain("quickAiActionIds({");
    expect(source).toMatch(/faceAiItems = [\s\S]*?\.slice\(\s*0,\s*quickAiLimit,?\s*\)/);
  });

  it("keeps every overflowed image AI action in the AI menu", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "img-1", kind: "image" }}
        removeBackground={() => {}}
        onRepaint={() => {}}
        onOutpaint={() => {}}
        onUpscale={() => {}}
        onAutoEnhance={() => {}}
        onVectorize={() => {}}
        onImageTo3d={() => {}}
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-quick-ai"');
    expect(html).toContain(`data-face-ai-limit="${MAX_FACE_AI_ACTIONS}"`);
    for (const id of AI_ACTION_IDS_BY_CONTEXT[AI_CONTEXT.IMAGE]) {
      const onBar = html.includes(`data-testid="editor-taskbar-${id}"`);
      const inMenu = Object.hasOwn(AI_ACTION_PURPOSE, id);
      expect(onBar || inMenu).toBe(true);
    }
    expect(html).toContain('data-testid="editor-taskbar-ai-tools-menu"');
    for (const id of ["chatgpt-web", "gemini-web"]) {
      expect(html).toContain(`data-testid="editor-taskbar-${id}"`);
      expect(html.indexOf('data-testid="editor-taskbar-ai-tools-menu"')).toBeLessThan(
        html.indexOf(`data-testid="editor-taskbar-${id}"`),
      );
    }
  });
});
