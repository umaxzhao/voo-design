import { afterEach, describe, expect, it, vi } from "vitest";
import { installTauriDesktopBridge } from "../../src/shared/tauri_desktop_bridge.js";

function install(platform) {
  const invoke = vi.fn();
  vi.stubGlobal("navigator", { platform });
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke } });
  installTauriDesktopBridge();
  return { invoke, updates: window.vooDesktop.updates };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Tauri updater", () => {
  it("reports native download status and delegates installation to Rust", async () => {
    const { invoke, updates } = install("MacIntel");
    invoke.mockResolvedValueOnce("downloaded").mockResolvedValueOnce(undefined);
    expect(await updates.status()).toEqual({ state: "downloaded" });
    await updates.quitAndInstall();
    expect(invoke.mock.calls).toEqual([["desktop_update_status", {}], ["install_desktop_update", {}]]);
  });

  it("does not report after unsubscribe even when a native check is pending", async () => {
    vi.useFakeTimers();
    const { invoke, updates } = install("MacIntel");
    let resolve;
    invoke.mockReturnValue(new Promise(ok => { resolve = ok; }));
    const listener = vi.fn();
    const stop = updates.onStatus(listener);
    await vi.advanceTimersByTimeAsync(3000);
    expect(invoke).toHaveBeenCalledTimes(1);
    stop();
    resolve("downloaded");
    await vi.advanceTimersByTimeAsync(6000);
    expect(listener).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it.each(["MacIntel", "Win32", "Linux x86_64"])("connects the updater on %s", async (platform) => {
    const { invoke, updates } = install(platform);
    invoke.mockResolvedValueOnce("idle");
    expect(await updates.status()).toEqual({ state: "idle" });
    expect(invoke).toHaveBeenCalledWith("desktop_update_status", {});
  });
});
