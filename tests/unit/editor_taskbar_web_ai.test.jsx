import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "zh" }),
}));

vi.mock("../../src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js", () => ({
  useMobileQuickbarPortal: () => null,
}));

vi.mock("../../src/canvas/components/editor_hooks/use_unlimited_svg_command.js", () => ({
  useUnlimitedSvgCommand: () => ({ run: vi.fn(), running: false }),
}));

import EditorContextualTaskBar from "../../src/canvas/components/editor_contextual_taskbar.jsx";

describe("bottom AI taskbar ChatGPT & Gemini web extension buttons", () => {
  it("renders ChatGPT and Gemini icons at the leftmost side of the image AI taskbar", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "img-1", kind: "image" }}
        removeBackground={() => {}}
        onRepaint={() => {}}
        onImageTo3d={() => {}}
      />,
    );
    const chatgptIdx = html.indexOf('data-testid="editor-taskbar-chatgpt-web"');
    const geminiIdx = html.indexOf('data-testid="editor-taskbar-gemini-web"');
    const removeBgIdx = html.indexOf('data-testid="editor-taskbar-ai-remove-bg"');
    expect(chatgptIdx).toBeGreaterThan(-1);
    expect(geminiIdx).toBeGreaterThan(chatgptIdx);
    expect(removeBgIdx).toBeGreaterThan(geminiIdx);
  });

  it("renders ChatGPT and Gemini icons at the leftmost side of the frame taskbar", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "frame-1", kind: "frame", isFrame: true }}
      />,
    );
    const chatgptIdx = html.indexOf('data-testid="editor-taskbar-chatgpt-web"');
    const geminiIdx = html.indexOf('data-testid="editor-taskbar-gemini-web"');
    const autoLayoutIdx = html.indexOf('data-testid="editor-taskbar-autoLayout"');
    expect(chatgptIdx).toBeGreaterThan(-1);
    expect(geminiIdx).toBeGreaterThan(chatgptIdx);
    expect(autoLayoutIdx).toBeGreaterThan(geminiIdx);
  });
});
