import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const webGenMocks = vi.hoisted(() => ({
  generateImageWeb: vi.fn(),
  resolveWebImageBridge: vi.fn(),
}));

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "zh" }),
}));

vi.mock("../../src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js", () => ({
  useMobileQuickbarPortal: () => null,
}));

vi.mock("../../src/canvas/components/editor_hooks/use_unlimited_svg_command.js", () => ({
  useUnlimitedSvgCommand: () => ({ run: vi.fn(), running: false }),
}));

vi.mock("../../src/canvas/agent/web_image_gen.js", () => ({
  generateImageWeb: webGenMocks.generateImageWeb,
  resolveWebImageBridge: webGenMocks.resolveWebImageBridge,
}));

import EditorContextualTaskBar from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import EditorContextualAiInput from "../../src/canvas/components/editor_contextual_ai_input.jsx";

beforeEach(() => {
  webGenMocks.generateImageWeb.mockReset();
  webGenMocks.resolveWebImageBridge.mockReset();
});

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

  it("renders the floating pill prompt bar with selected canvas object chip, input, send button, and caret", () => {
    const html = renderToStaticMarkup(
      <EditorContextualAiInput
        selectedNode={{ id: "img-1", kind: "image", name: "Image" }}
        placeholder="参考这张图片帮我画一张新的风格"
        caretLeft={72}
      />,
    );
    expect(html).toContain('data-testid="editor-contextual-ai-target"');
    expect(html).toContain(">Image<");
    expect(html).toContain('data-testid="editor-contextual-ai-input"');
    expect(html).toContain('data-testid="editor-contextual-ai-submit"');
    expect(html).toContain('data-testid="editor-contextual-ai-caret"');
    expect(html).toContain("left:72px");
  });

  it("renders floating AI popover above the taskbar when initialAiOpen is true", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "img-1", kind: "image", name: "Hero Photo" }}
        initialAiOpen
        onRepaint={() => {}}
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-ai-popover"');
    expect(html).toContain('data-testid="editor-contextual-ai-target"');
    expect(html).toContain("Hero Photo");
  });
});
