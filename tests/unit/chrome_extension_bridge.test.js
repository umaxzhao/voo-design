import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDesktopWebBridge } from "../../electron/desktop_web_bridge.js";
import { upgradePinterestImageUrl } from "../../src/content/pinterest_content.js";
import {
  probeLocalDesktopApp,
  resolvePreferredVooUrl,
} from "../../extension/background_main.js";

describe("Chrome extension + Desktop Web Bridge", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it("upgrades Pinterest thumbnail URLs to /originals/", () => {
    expect(
      upgradePinterestImageUrl("https://i.pinimg.com/236x/ab/cd/ef/sample.jpg"),
    ).toBe("https://i.pinimg.com/originals/ab/cd/ef/sample.jpg");
    expect(
      upgradePinterestImageUrl("https://i.pinimg.com/736x/12/34/56/pin.png"),
    ).toBe("https://i.pinimg.com/originals/12/34/56/pin.png");
    expect(
      upgradePinterestImageUrl("https://example.com/236x/other.jpg"),
    ).toBe("https://example.com/236x/other.jpg");
  });

  it("opens local desktop app URL when running and falls back to web URL when offline", async () => {
    const onlineFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, appUrl: "http://127.0.0.1:17633/" }),
    }));
    expect(await probeLocalDesktopApp(onlineFetch)).toBe("http://127.0.0.1:17633/");
    expect(await resolvePreferredVooUrl(onlineFetch)).toBe("http://127.0.0.1:17633/");

    const offlineFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(await probeLocalDesktopApp(offlineFetch)).toBeNull();
    expect(await resolvePreferredVooUrl(offlineFetch)).toBe("https://voo.run/editor/");
  });

  it("serves desktop health, Pinterest import queue, web-image generation, and shared settings/projects", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-bridge-test-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const mockBridge = { linked: true };
    const mockService = {
      generate: vi.fn(async (args) => ({
        ok: true,
        images: [{ dataUrl: "data:image/png;base64,AAA", prompt: args.prompt }],
      })),
      cancel: vi.fn(() => true),
    };

    const webBridge = createDesktopWebBridge({
      editorPort: 0,
      sharedStateDir: tmpDir,
      bridge: mockBridge,
      service: mockService,
    });
    const info = await webBridge.start();
    cleanups.push(() => webBridge.stop());

    const base = `http://127.0.0.1:${info.port}`;

    // Health check
    const health = await (await fetch(`${base}/api/desktop/health`)).json();
    expect(health.ok).toBe(true);
    expect(health.linked).toBe(true);
    expect(health.appUrl).toBe(`${base}/`);

    // ChatGPT / Gemini web image generation
    const genRes = await (
      await fetch(`${base}/api/web-image/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "chatgpt", prompt: "neon cat", count: 1 }),
      })
    ).json();
    expect(genRes.ok).toBe(true);
    expect(genRes.images).toHaveLength(1);
    expect(mockService.generate).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "chatgpt", prompt: "neon cat" }),
    );

    // Pinterest import queue
    const importRes = await (
      await fetch(`${base}/api/import-image`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dataUrl: "data:image/jpeg;base64,BBB",
          name: "Cool Poster",
          sourceUrl: "https://www.pinterest.com/pin/123/",
        }),
      })
    ).json();
    expect(importRes.ok).toBe(true);

    const pending = await (await fetch(`${base}/api/pending-import`)).json();
    expect(pending.item?.name).toBe("Cool Poster");
    expect(pending.item?.dataUrl).toBe("data:image/jpeg;base64,BBB");
    const pendingSecond = await (await fetch(`${base}/api/pending-import`)).json();
    expect(pendingSecond.item).toBeNull();

    // Shared settings persistence across Desktop App and Chrome
    await fetch(`${base}/api/shared-state/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: { "ciw.locale": "zh", "voo.theme": "dark" } }),
    });
    const settings = await (await fetch(`${base}/api/shared-state/settings`)).json();
    expect(settings.entries["ciw.locale"]).toBe("zh");
    expect(settings.entries["voo.theme"]).toBe("dark");
  });
});
