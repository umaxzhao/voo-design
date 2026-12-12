import { describe, expect, it, vi } from "vitest";
import * as webImage from "../../src/canvas/agent/web_image_gen.js";
import {
  DESKTOP_REQUIRED_MESSAGE,
  generateImageWeb,
  webImageStatusLine,
} from "../../src/canvas/agent/web_image_gen.js";

describe("generateImageWeb", () => {
  it("distinguishes explicit editable design requests from image redesign prompts", () => {
    expect(webImage.isEditableWebDesignPrompt("帮我生成成设计")).toBe(true);
    expect(webImage.isEditableWebDesignPrompt("Rebuild as editable HTML")).toBe(true);
    expect(webImage.isEditableWebDesignPrompt("把这张图片生成成设计稿，移动端票务首页")).toBe(true);
    expect(webImage.isEditableWebDesignPrompt("生成一个可编辑的 SVG 矢量图标")).toBe(true);
    expect(webImage.isEditableWebDesignPrompt("帮我重新设计这张图片")).toBe(false);
    expect(webImage.isEditableWebDesignPrompt("生成一张透明背景的宝箱图片")).toBe(false);
    expect(webImage.isEditableWebDesignPrompt("Make a website mockup image")).toBe(false);
  });

  it("selects the desktop transport without requiring Chrome runtime in the renderer", async () => {
    const bridge = { webImageGenerate: vi.fn() };
    expect(await webImage.resolveWebImageBridge(bridge)).toBe(bridge);
  });

  it("tells the browser build that the desktop app is required", async () => {
    const result = await generateImageWeb(
      { provider: "chatgpt", prompt: "a chair" },
      { bridge: undefined },
    );
    expect(result).toEqual({
      ok: false,
      code: "needsDesktopApp",
      error: DESKTOP_REQUIRED_MESSAGE,
    });
  });

  it("forwards the job through the desktop bridge and reports progress", async () => {
    const listeners = new Set();
    const webImageGenerate = vi.fn(async () => {
      for (const listener of listeners) listener({ jobId: "job-9", stage: "generating", provider: "chatgpt" });
      return { ok: true, images: [{ dataUrl: "data:image/png;base64,x", width: 8, height: 8 }] };
    });
    const onProgress = vi.fn();
    const result = await generateImageWeb(
      { provider: "chatgpt", prompt: "a chair", count: 1 },
      {
        jobId: "job-9",
        onProgress,
        bridge: {
          webImageGenerate,
          onWebImageProgress: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
    );
    expect(webImageGenerate).toHaveBeenCalledWith({
      provider: "chatgpt",
      prompt: "a chair",
      count: 1,
      jobId: "job-9",
    });
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ stage: "generating" }));
    expect(result.ok).toBe(true);
    expect(webImageStatusLine("chatgpt", "generating")).toBe("ChatGPT: generating…");
    expect(webImageStatusLine("chatgpt", "login_required")).toBe(
      "Please sign in to ChatGPT in the Chrome window",
    );
  });

  it("forwards selected canvas reference images through the web bridge", async () => {
    const webImageGenerate = vi.fn(async () => ({
      ok: true,
      images: [{ dataUrl: "data:image/png;base64,out", width: 8, height: 8 }],
    }));
    const refUrl = "data:image/png;base64,ref1";
    const result = await generateImageWeb(
      { provider: "gemini", prompt: "redraw in watercolor style", count: 1, images: [refUrl] },
      { jobId: "job-ref", bridge: { webImageGenerate } },
    );
    expect(webImageGenerate).toHaveBeenCalledWith({
      provider: "gemini",
      prompt: "redraw in watercolor style",
      count: 1,
      images: [refUrl],
      jobId: "job-ref",
    });
    expect(result.ok).toBe(true);
  });
});


it("unsubscribes progress immediately when a web image job is cancelled", async () => {
  const controller = new AbortController();
  const unsubscribe = vi.fn();
  let finish;
  const result = generateImageWeb({ provider: "chatgpt", prompt: "test", count: 1 }, {
    signal: controller.signal, onProgress: vi.fn(),
    bridge: { onWebImageProgress: () => unsubscribe,
      webImageGenerate: () => new Promise((resolve) => { finish = resolve; }),
    },
  });
  await Promise.resolve();
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(unsubscribe).toHaveBeenCalledOnce();
  finish({ ok: true, images: [] });
});
