import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { installTauriDesktopBridge } from "../../src/shared/tauri_desktop_bridge.js";

// The Tauri shell is the Linux desktop build. Its window controls are the only
// chrome on a frameless Linux window, so their state must come from the window.
describe("Tauri desktop bridge window controls", () => {
  const prevWindow = globalThis.window;

  let resizeListeners;

  beforeEach(() => {
    // A real listener registry, so a removed handler really stops receiving.
    resizeListeners = new Set();
    globalThis.window = {
      __TAURI_INTERNALS__: { invoke: vi.fn() },
      addEventListener: vi.fn((type, listener) => { if (type === "resize") resizeListeners.add(listener); }),
      removeEventListener: vi.fn((type, listener) => { if (type === "resize") resizeListeners.delete(listener); }),
    };
    // The Linux WebView (WebKitGTK) reports a Linux navigator; the test host is macOS.
    vi.stubGlobal("navigator", { platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" });
  });

  afterEach(() => {
    globalThis.window = prevWindow;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports the maximize state after toggling so the title bar icon cannot go stale", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    invoke.mockImplementation(async (cmd) => {
      if (cmd === "plugin:window|toggle_maximize") return null; // the command returns nothing
      if (cmd === "plugin:window|is_maximized") return true;
      return undefined;
    });

    installTauriDesktopBridge();
    const controls = globalThis.window.vooDesktop.windowControls;
    expect(controls.supported).toBe(true);

    expect(await controls.toggleMaximize()).toEqual({ maximized: true });
    expect(invoke.mock.calls.map((call) => call[0])).toEqual([
      "plugin:window|toggle_maximize",
      "plugin:window|is_maximized",
    ]);
  });

  it("reports a restored window as not maximized", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    invoke.mockImplementation(async (cmd) => (cmd === "plugin:window|is_maximized" ? false : null));

    installTauriDesktopBridge();
    expect(await globalThis.window.vooDesktop.windowControls.toggleMaximize()).toEqual({ maximized: false });
  });

  // A double-click on a drag region, a keyboard shortcut or a tiling compositor
  // maximizes the window without going through the title bar buttons, so the
  // bridge has to push the state or the icon stays on its old label.
  it("pushes the maximize state when the compositor resizes the window", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    invoke.mockImplementation(async (cmd) => (cmd === "plugin:window|is_maximized" ? true : null));

    installTauriDesktopBridge();
    const seen = [];
    const stop = globalThis.window.vooDesktop.windowControls.onMaximizedChange((value) => seen.push(value));
    const resize = [...resizeListeners][0];
    expect(typeof resize).toBe("function");

    resize();
    await vi.waitFor(() => expect(seen).toEqual([true]));

    stop();
    expect(globalThis.window.removeEventListener).toHaveBeenCalledWith("resize", resize);
    [...resizeListeners].forEach((listener) => listener());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([true]);
  });

  // A resize drag fires many events and each read is an async IPC round trip.
  // An older read that resolves last must not overwrite a newer state, or the
  // title bar icon flips back to the state before the compositor change.
  it("ignores a resize read that resolves after a newer one", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    const pending = [];
    invoke.mockImplementation((cmd) => {
      if (cmd !== "plugin:window|is_maximized") return Promise.resolve(null);
      return new Promise((resolve) => pending.push(resolve));
    });

    installTauriDesktopBridge();
    const seen = [];
    globalThis.window.vooDesktop.windowControls.onMaximizedChange((value) => seen.push(value));
    const resize = [...resizeListeners][0];

    resize();
    resize();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pending).toHaveLength(2);

    pending[1](false); // the newer read: the window was restored
    pending[0](true); // the older read resolves last and is stale
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(seen).toEqual([false]);
  });
});
