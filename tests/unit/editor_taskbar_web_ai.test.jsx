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

import EditorContextualTaskBar, { defaultAiInputMode } from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import EditorContextualAiInput from "../../src/canvas/components/editor_contextual_ai_input.jsx";
import { setSetting } from "../../src/shared/settings.js";
import {
  LIGHTWEIGHT_WEB_PLATFORM,
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
} from "../../src/canvas/components/onboarding/onboarding_state.js";

beforeEach(() => {
  webGenMocks.generateImageWeb.mockReset();
  webGenMocks.resolveWebImageBridge.mockReset();
  setSetting(ONBOARDING_MODE_KEY, null);
  setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, null);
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
    const redesignIdx = html.indexOf('data-testid="editor-taskbar-ai-redesign"');
    const removeBgIdx = html.indexOf('data-testid="editor-taskbar-ai-remove-bg"');
    expect(chatgptIdx).toBeGreaterThan(-1);
    expect(geminiIdx).toBeGreaterThan(chatgptIdx);
    expect(redesignIdx).toBeGreaterThan(geminiIdx);
    expect(removeBgIdx).toBeGreaterThan(redesignIdx);
    const toolsIdx = html.indexOf('data-testid="editor-taskbar-ai-tools"');
    expect(toolsIdx).toBeGreaterThan(geminiIdx);
    expect(html.slice(toolsIdx, redesignIdx)).toContain("text-accent-purple");
    expect(html.slice(toolsIdx, redesignIdx)).toContain("hover:text-white");
    expect(html).toContain('data-testid="editor-taskbar-ai-tools-guide"');
  });

  it("renders ChatGPT, Gemini, and AI redesign tools for a selected frame with purple default and white hover", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "frame-1", kind: "frame", isFrame: true }}
      />,
    );
    const chatgptIdx = html.indexOf('data-testid="editor-taskbar-chatgpt-web"');
    const geminiIdx = html.indexOf('data-testid="editor-taskbar-gemini-web"');
    const redesignIdx = html.indexOf('data-testid="editor-taskbar-ai-redesign"');
    const layoutIdx = html.indexOf('data-testid="editor-taskbar-ai-layout"');
    const restyleIdx = html.indexOf('data-testid="editor-taskbar-ai-restyle"');
    const timelineIdx = html.indexOf('data-testid="editor-taskbar-frame-timeline"');
    const previewIdx = html.indexOf('data-testid="editor-taskbar-frame-preview"');
    const moreIdx = html.indexOf('data-testid="editor-taskbar-more"');
    expect(chatgptIdx).toBeGreaterThan(-1);
    expect(geminiIdx).toBeGreaterThan(chatgptIdx);
    expect(redesignIdx).toBeGreaterThan(geminiIdx);
    expect(layoutIdx).toBeGreaterThan(redesignIdx);
    expect(restyleIdx).toBeGreaterThan(layoutIdx);
    const toolsIdx = html.indexOf('data-testid="editor-taskbar-ai-tools"');
    expect(timelineIdx).toBeGreaterThan(toolsIdx);
    expect(html).not.toContain('data-testid="editor-taskbar-frame-play"');
    expect(previewIdx).toBeGreaterThan(timelineIdx);
    expect(moreIdx).toBeGreaterThan(previewIdx);
    expect(html.slice(toolsIdx, redesignIdx)).toContain("text-accent-purple");
    expect(html.slice(toolsIdx, redesignIdx)).toContain("hover:text-white");
    expect(html).toContain('data-testid="editor-taskbar-ai-tools-guide"');
  });

  it.each([
    [LIGHTWEIGHT_WEB_PLATFORM.GEMINI, "gemini-web", "editor.taskbar.geminiWebPlaceholder"],
    [LIGHTWEIGHT_WEB_PLATFORM.CHATGPT, "chatgpt-web", "editor.taskbar.chatgptWebPlaceholder"],
  ])("defaults the AI input to %s web", (platform, mode, placeholder) => {
    setSetting(ONBOARDING_MODE_KEY, ONBOARDING_MODE.LIGHTWEIGHT);
    setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, platform);
    expect(defaultAiInputMode()).toBe(mode);
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "frame-1", kind: "frame", isFrame: true }}
        initialAiOpen
      />,
    );
    expect(html).toContain(placeholder);
  });

  it.each([
    LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD,
    LIGHTWEIGHT_WEB_PLATFORM.NONE,
  ])("keeps the agent default for %s", (platform) => {
    setSetting(ONBOARDING_MODE_KEY, ONBOARDING_MODE.LIGHTWEIGHT);
    setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, platform);
    expect(defaultAiInputMode()).toBe("agent");
  });

  it("renders AI rewrite, polish, and translate tools for selected text", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "txt-1", kind: "text", name: "Headline" }}
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-ai-rewrite"');
    expect(html).toContain('data-testid="editor-taskbar-frame-timeline"');
    expect(html).toContain('data-testid="editor-taskbar-ai-polish"');
    expect(html).toContain('data-testid="editor-taskbar-ai-translate"');
    expect(html).toContain('data-testid="editor-taskbar-more"');
  });

  it("renders AI edit, restyle, and render tools for selected shapes", () => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "rect-1", kind: "rect", name: "Rectangle" }}
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-ai-edit-shape"');
    expect(html).toContain('data-testid="editor-taskbar-ai-restyle"');
    expect(html).toContain('data-testid="editor-taskbar-ai-render-shape"');
    expect(html).toContain('data-testid="editor-taskbar-more"');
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
