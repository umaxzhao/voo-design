import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { installTauriDesktopBridge } from "../../src/shared/tauri_desktop_bridge.js";

// The Tauri shell is the Linux desktop build. Its window controls are the only
// chrome on a frameless Linux window, so their state must come from the window.
describe("Tauri desktop bridge window controls", () => {
  const prevWindow = globalThis.window;

  beforeEach(() => {
    globalThis.window = {
      __TAURI_INTERNALS__: { invoke: vi.fn() },
      addEventListener: vi.fn(),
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
});
