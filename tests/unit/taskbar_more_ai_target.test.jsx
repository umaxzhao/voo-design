// More is the single AI menu on the bottom bar and it stays visible at every
// selection width, so its trigger has to meet the 24x24 minimum of WCAG 2.5.8
// and carry the AI mark that makes the menu discoverable.
if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import React from "react";
import { describe, expect, it, vi } from "vitest";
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

import EditorContextualTaskBar from "../../src/canvas/components/editor_contextual_taskbar.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("contextual taskbar More AI target", () => {
  it("gives the More trigger at least 24x24 and an AI mark", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar selected={{ id: "rect-1", kind: "rect" }} />,
    );
    const tag = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      button.includes('data-testid="editor-taskbar-more"'),
    );
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(html).toContain('data-testid="editor-taskbar-more-ai-mark"');
  });

  it("opens the More menu downward near the top edge and keeps it hidden when closed", () => {
    const nearTop = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "rect-1", kind: "rect" }}
        docRect={{ x: 40, y: 80, width: 120, height: 60 }}
      />,
    );
    const menuTag = (nearTop.match(/<div\b[^>]*data-testid="editor-taskbar-more-menu"[^>]*>/) ?? [])[0];
    expect(menuTag).toBeDefined();
    expect(menuTag).toContain("top-full");
    expect(menuTag).not.toContain("bottom-full");
    expect(menuTag).toContain("hidden");

    const nearBottom = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "rect-1", kind: "rect" }}
        docRect={{ x: 40, y: 600, width: 120, height: 60 }}
      />,
    );
    const bottomTag = (nearBottom.match(/<div\b[^>]*data-testid="editor-taskbar-more-menu"[^>]*>/) ?? [])[0];
    expect(bottomTag).toContain("bottom-full");

    const noRect = renderToStaticMarkup(
      <EditorContextualTaskBar selected={{ id: "rect-1", kind: "rect", x: 40, y: 40, width: 120, height: 60 }} />,
    );
    const noRectTag = (noRect.match(/<div\b[^>]*data-testid="editor-taskbar-more-menu"[^>]*>/) ?? [])[0];
    expect(noRectTag).toContain("top-full");
  });
});
