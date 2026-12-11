import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { installTauriDesktopBridge } from "../../src/shared/tauri_desktop_bridge.js";

describe("Tauri Desktop Bridge file dialog & binary I/O contract", () => {
  const prevWindow = globalThis.window;

  beforeEach(() => {
    globalThis.window = {
      __TAURI_INTERNALS__: {
        invoke: vi.fn(),
      },
    };
  });

  afterEach(() => {
    globalThis.window = prevWindow;
    vi.restoreAllMocks();
  });

  it("matches Electron saveFileDialog contract: returns string path or null when canceled", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    invoke.mockResolvedValueOnce("/Users/test/Desktop/Hero.voo");
    invoke.mockResolvedValueOnce(null);

    installTauriDesktopBridge();

    const saved = await globalThis.window.electronAPI.saveFileDialog({
      defaultPath: "Hero.voo",
    });
    expect(saved).toBe("/Users/test/Desktop/Hero.voo");

    const canceled = await globalThis.window.electronAPI.saveFileDialog({
      defaultPath: "Hero.voo",
    });
    expect(canceled).toBeNull();
  });

  it("writes optional text content when saveFileDialog is called with content", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    invoke.mockResolvedValueOnce("/Users/test/Desktop/doc.json");
    invoke.mockResolvedValueOnce(true);

    installTauriDesktopBridge();

    const saved = await globalThis.window.electronAPI.saveFileDialog({
      defaultPath: "doc.json",
      content: '{"ok":true}',
    });
    expect(saved).toBe("/Users/test/Desktop/doc.json");
    expect(invoke).toHaveBeenCalledWith("write_file_text", {
      filePath: "/Users/test/Desktop/doc.json",
      content: '{"ok":true}',
    });
  });

  it("matches Electron openFileDialog contract: returns { filePath, bytes } or null", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    invoke.mockResolvedValueOnce("/Users/test/Desktop/Hero.voo");
    invoke.mockResolvedValueOnce([86, 79, 79, 1]);
    invoke.mockResolvedValueOnce(null);

    installTauriDesktopBridge();

    const opened = await globalThis.window.electronAPI.openFileDialog({ title: "Open" });
    expect(opened.filePath).toBe("/Users/test/Desktop/Hero.voo");
    expect(opened.bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(opened.bytes)).toEqual([86, 79, 79, 1]);

    const canceled = await globalThis.window.electronAPI.openFileDialog();
    expect(canceled).toBeNull();
  });

  it("drains Finder-open paths from the native queue without using the picker", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    const paths = ["/Users/test/Desktop/设计草稿.voo"];
    invoke.mockResolvedValueOnce(paths);
    installTauriDesktopBridge();
    expect(await globalThis.window.vooDesktop.takePendingVooFiles()).toEqual(paths);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("take_pending_voo_files", {});
  });

  it("streams Uint8Array bytes through write_start, write_chunk and write_finish", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    invoke.mockResolvedValueOnce("write-1");
    invoke.mockResolvedValueOnce(undefined);
    invoke.mockResolvedValueOnce({ ok: true });

    installTauriDesktopBridge();

    const bytes = new Uint8Array([1, 2, 3, 4]);
    const result = await globalThis.window.electronAPI.writeFileBytes("/Users/test/a.voo", bytes);
    expect(result).toEqual({ ok: true });
    expect(invoke).toHaveBeenNthCalledWith(1, "write_start", { filePath: "/Users/test/a.voo" });
    expect(invoke).toHaveBeenNthCalledWith(2, "write_chunk", bytes, { headers: { "x-write-id": "write-1" } });
    expect(invoke).toHaveBeenNthCalledWith(3, "write_finish", { id: "write-1" });
  });
});
