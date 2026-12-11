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

import EditorContextualTaskBarSlot from "../../src/canvas/components/editor_contextual_taskbar_slot.jsx";

const read = (file) => readFileSync(`src/canvas/components/${file}`, "utf8");

describe("single dock instance", () => {
  it("mounts the contextual taskbar once in the editor shell, not per artboard", () => {
    const shell = read("image_editor.jsx");
    expect(shell.match(/<EditorContextualTaskBarSlot/g)).toHaveLength(1);
    expect(shell).toContain('data-testid="editor-zoom-position"');
    for (const page of ["editor_page.jsx", "editor_free_page.jsx", "editor_full_page.jsx"]) {
      expect(read(page), page).not.toContain("EditorContextualTaskBarSlot");
    }
    expect(read("editor_free_page.jsx")).not.toContain('data-testid="editor-page-toolbar"');
  });

  it("docks above the zoom bar instead of taking a per-artboard rect", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBarSlot
        doc={{ nodes: [] }}
        focused
        engine={{}}
        selected={{ id: "rect-1", kind: "rect" }}
        selectedIds={["rect-1"]}
      />,
    );
    expect(html).toContain('data-testid="editor-contextual-taskbar"');
    expect(html).toContain("bottom:3.25rem");
    expect(html).toContain("left:50%");
  });

  it("renders nothing without a focused document", () => {
    expect(
      renderToStaticMarkup(<EditorContextualTaskBarSlot doc={null} focused />),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <EditorContextualTaskBarSlot doc={{ nodes: [] }} focused={false} />,
      ),
    ).toBe("");
  });
});
