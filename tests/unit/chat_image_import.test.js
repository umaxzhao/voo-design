import { describe, expect, it, vi } from "vitest";
import { importChatImage } from "../../extension/chat_image_import.js";

const sender = { frameId: 0, tab: { id: 1 }, url: "https://gemini.google.com/app/example" };
const message = { dataUrl: "data:image/png;base64,AA==", name: "Example" };

function chromeFixture(openTabs = []) {
  return {
    tabs: {
      query: vi.fn().mockResolvedValue(openTabs),
      create: vi.fn().mockResolvedValue({ id: 9 }),
      update: vi.fn().mockResolvedValue(undefined),
    },
    scripting: { executeScript: vi.fn().mockResolvedValue([{ result: "inserted" }]) },
  };
}

describe("importing a generated chat image", () => {
  it("checks the sender and media before querying editor tabs", async () => {
    const chrome = chromeFixture();
    const preferred = vi.fn();
    await expect(importChatImage(chrome, { ...sender, frameId: 2 }, message, preferred)).resolves.toMatchObject({ ok: false });
    await expect(importChatImage(chrome, { ...sender, url: "https://unrelated.example/" }, message, preferred)).resolves.toMatchObject({ ok: false });
    await expect(importChatImage(chrome, sender, { dataUrl: "data:image/svg+xml;base64,AA==" }, preferred)).resolves.toMatchObject({ ok: false });
    expect(chrome.tabs.query).not.toHaveBeenCalled();
  });

  it("inserts in the most recently used VOO editor and ignores unrelated tabs", async () => {
    const chrome = chromeFixture([
      { id: 2, url: "https://voo.run/editor/", lastAccessed: 10 },
      { id: 3, url: "http://127.0.0.1:17633/", lastAccessed: 20 },
      { id: 4, url: "https://voo.run/downloads/", lastAccessed: 30 },
    ]);
    const preferred = vi.fn();
    chrome.tabs.update.mockRejectedValueOnce(new Error("focus race"));
    await expect(importChatImage(chrome, sender, message, preferred)).resolves.toEqual({ ok: true });
    expect(chrome.scripting.executeScript).toHaveBeenCalledTimes(1);
    expect(chrome.scripting.executeScript).toHaveBeenCalledWith(expect.objectContaining({
      target: { tabId: 3 }, world: "MAIN",
      args: ["http://127.0.0.1:17633/", message.dataUrl, message.name, 1600],
    }));
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });

  it("opens a canvas if the matching editor tab has no document", async () => {
    const chrome = chromeFixture([{ id: 2, url: "https://voo.run/editor/" }]);
    chrome.scripting.executeScript.mockResolvedValueOnce([{ result: "editor_not_ready" }]);
    await expect(importChatImage(chrome, sender, message, vi.fn())).resolves.toEqual({ ok: true });
    expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: "https://voo.run/editor/?harness=1" });
    expect(chrome.scripting.executeScript).toHaveBeenLastCalledWith(expect.objectContaining({ target: { tabId: 9 } }));
  });
});
