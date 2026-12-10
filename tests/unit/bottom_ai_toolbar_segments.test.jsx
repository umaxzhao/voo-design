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
import { TOOL } from "../../src/canvas/editor/editor_constants.js";

const renderBar = (props = {}) =>
  renderToStaticMarkup(<EditorContextualTaskBar {...props} />);

const indexOf = (html, id) => html.indexOf(`data-testid="${id}"`);

describe("four-segment contextual toolbar", () => {
  it("renders identity, AI, edit, and More in that order", () => {
    const html = renderBar({
      selected: { id: "txt-1", kind: "text", name: "Headline" },
      selectedIds: ["txt-1"],
    });
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="editor.bottomBar.actions"');
    expect(html).toContain('data-testid="editor-taskbar-identity"');
    expect(html).toContain(">Headline<");
    expect(html).toContain('data-testid="editor-taskbar-ai-segment"');
    expect(html).toContain('aria-label="editor.bottomBar.aiGroup"');
    expect(html).toContain('data-testid="editor-taskbar-edit-segment"');
    expect(html).toContain('aria-label="editor.bottomBar.editGroup"');
    expect(html).toContain('data-testid="editor-taskbar-more-segment"');
    const order = [
      "editor-taskbar-identity",
      "editor-taskbar-ai-segment",
      "editor-taskbar-edit-segment",
      "editor-taskbar-more-segment",
    ].map((id) => indexOf(html, id));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("names a multi-selection by its layer count", () => {
    const html = renderBar({
      selected: { id: "a", kind: "rect" },
      selectedIds: ["a", "b", "c"],
    });
    expect(html).toContain('data-testid="editor-taskbar-identity"');
    expect(html).toContain("editor.bottomBar.layerCount");
    expect(html).toContain("3");
  });

  it("drops AI and More in transform mode but keeps identity and the mode edit actions", () => {
    const html = renderBar({
      selected: { id: "a", kind: "rect" },
      engine: { getSelectionTransform: () => ({ x: 0 }) },
    });
    expect(html).toContain("editor.taskbar.transform");
    expect(html).toContain('data-testid="editor-taskbar-edit-segment"');
    expect(html).toContain('data-testid="editor-taskbar-applyTransform"');
    expect(html).toContain('data-testid="editor-taskbar-cancelTransform"');
    expect(html).not.toContain('data-testid="editor-taskbar-ai-segment"');
    expect(html).not.toContain('data-testid="editor-taskbar-more-segment"');
  });

  it("keeps the pixel-selection repaint in AI and the selection modes in edit", () => {
    const html = renderBar({
      selected: { id: "img-1", kind: "image" },
      selectedIds: ["img-1"],
      hasSelection: true,
      onRepaint: () => {},
    });
    expect(html).toContain("editor.taskbar.aiContext.pixel");
    expect(html).toContain('data-testid="editor-taskbar-ai-sparkle"');
    for (const id of ["transform", "invert", "deselect"]) {
      expect(html).toContain(`data-testid="editor-taskbar-${id}"`);
    }
    expect(html).not.toContain('data-testid="editor-taskbar-more-segment"');
  });

  it("still renders AI generation, marquee/lasso, and More with an empty selection", () => {
    const html = renderBar({ tool: TOOL.MARQUEE, engine: {} });
    expect(html).not.toContain('data-testid="editor-taskbar-identity"');
    expect(html).toContain('data-testid="editor-taskbar-ai-segment"');
    expect(html).toContain('data-testid="editor-taskbar-ai-gen-image"');
    expect(html).toContain('data-testid="editor-taskbar-marquee"');
    expect(html).toContain('data-testid="editor-taskbar-lasso"');
    expect(html).toContain('data-testid="editor-taskbar-more-segment"');
  });
});
