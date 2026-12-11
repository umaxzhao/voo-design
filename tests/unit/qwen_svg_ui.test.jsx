if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

import EditorContextualTaskbar from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import QwenSvgSettingsRow, { applyQwenSvgToggle, saveQwenSvgEndpoint } from "../../src/canvas/components/qwen_svg_settings_row.jsx";
import { runQwenSvgPrompt } from "../../src/canvas/components/editor_hooks/use_qwen_svg_command.js";
import { QWEN_SVG_ENABLED_KEY, getLocalQwenSvg, removeLocalQwenSvg } from "../../src/shared/qwen_svg_local.js";
import { getSetting, setSetting } from "../../src/shared/settings.js";
import sceneEditorEn from "../../src/shared/i18n/scene-editor-en.js";
import sceneEditorZh from "../../src/shared/i18n/scene-editor-zh.js";

const imageNode = { id: "img-1", kind: "image", x: 0, y: 0, width: 320, height: 240 };

function renderImageTaskbar() {
  return renderToStaticMarkup(
    <EditorContextualTaskbar
      engine={{ getSelected: () => imageNode, getSelectedIds: () => [imageNode.id] }}
      selected={imageNode}
      selectedIds={[imageNode.id]}
      initialMoreOpen
      docked
    />,
  );
}

afterEach(async () => {
  await setSetting(QWEN_SVG_ENABLED_KEY, false);
  await removeLocalQwenSvg();
});

describe("Qwen-SVG vectorize menu entry", () => {
  it("is hidden while the experimental toggle is off", async () => {
    await setSetting(QWEN_SVG_ENABLED_KEY, false);
    const html = renderImageTaskbar();
    expect(html).not.toContain('data-testid="editor-taskbar-ai-vectorize-qwen"');
  });

  it("is visible in the AI tools menu when the toggle is on", async () => {
    await setSetting(QWEN_SVG_ENABLED_KEY, true);
    const html = renderImageTaskbar();
    expect(html).toContain('data-testid="editor-taskbar-ai-vectorize-qwen"');
    expect(html).toContain("editor.qwenSvg.action");
  });
});

describe("Qwen-SVG settings switch", () => {
  it("toggling stores the setting and shows/hides the More menu entry", async () => {
    await setSetting(QWEN_SVG_ENABLED_KEY, false);
    const before = renderToStaticMarkup(<QwenSvgSettingsRow />);
    expect(before).toContain('data-testid="settings-enable-qwen-svg"');
    expect(before).toContain('aria-checked="false"');
    expect(renderImageTaskbar()).not.toContain("editor-taskbar-ai-vectorize-qwen");

    await applyQwenSvgToggle(true);
    expect(getSetting(QWEN_SVG_ENABLED_KEY)).toBe(true);
    const after = renderToStaticMarkup(<QwenSvgSettingsRow />);
    expect(after).toContain('aria-checked="true"');
    expect(renderImageTaskbar()).toContain("editor-taskbar-ai-vectorize-qwen");

    await applyQwenSvgToggle(false);
    expect(getSetting(QWEN_SVG_ENABLED_KEY)).toBe(false);
    expect(renderImageTaskbar()).not.toContain("editor-taskbar-ai-vectorize-qwen");
  });
});

describe("Qwen-SVG endpoint settings", () => {
  it("renders the endpoint field and the unpublished-weights hint", () => {
    const html = renderToStaticMarkup(<QwenSvgSettingsRow />);
    expect(html).toContain('data-testid="settings-qwen-svg-endpoint"');
    expect(html).toContain('data-testid="settings-qwen-svg-endpoint-save"');
    expect(html).toContain("settings.assistant.qwenSvgHint");
    expect(html).toContain("settings.assistant.qwenSvgEndpointHint");
  });

  it("saves a loopback endpoint and rejects an invalid URL without replacing it", async () => {
    await expect(saveQwenSvgEndpoint("http://127.0.0.1:10001/v1")).resolves.toMatchObject({
      baseUrl: "http://127.0.0.1:10001/v1",
    });
    await expect(saveQwenSvgEndpoint("https://remote.example/v1")).rejects.toMatchObject({
      code: "invalidLocalEndpoint",
    });
    expect((await getLocalQwenSvg()).baseUrl).toBe("http://127.0.0.1:10001/v1");
  });
});

describe("Qwen-SVG error feedback", () => {
  it("shows a readable toast when the model has no weights", async () => {
    const engine = { setRegionHint: vi.fn() };
    const result = await runQwenSvgPrompt({
      engine,
      prompt: "a leaf mark",
      generate: async () => {
        throw Object.assign(new Error("not available"), { code: "qwenSvgModelNotAvailable" });
      },
    });
    expect(result.ok).toBe(false);
    expect(engine.setRegionHint).toHaveBeenNthCalledWith(1, "editor.qwenSvg.working");
    expect(engine.setRegionHint).toHaveBeenLastCalledWith("editor.qwenSvg.modelUnavailable", "error");
    expect(sceneEditorEn["editor.qwenSvg.modelUnavailable"]).toMatch(/not available/i);
    expect(sceneEditorZh["editor.qwenSvg.modelUnavailable"]).toContain("不可用");
  });

  it("reports success through the same hint channel", async () => {
    const engine = { setRegionHint: vi.fn() };
    const result = await runQwenSvgPrompt({ engine, prompt: "a leaf mark", generate: async () => ({ ok: true }) });
    expect(result.ok).toBe(true);
    expect(engine.setRegionHint).toHaveBeenLastCalledWith("editor.qwenSvg.done");
  });
});
