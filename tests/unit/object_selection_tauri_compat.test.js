import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appRendererUsesSingleThreadedWasm,
  isLocalMattingSupported,
} from "../../src/canvas/editor/ai_capabilities.js";
import { objectStrokeMask } from "../../src/canvas/editor/object-stroke-mask.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AI object selection Tauri/WKWebView compatibility", () => {
  it("supports local matting when CacheStorage is unavailable but IndexedDB is present (Tauri WKWebView)", () => {
    vi.stubGlobal("caches", undefined);
    vi.stubGlobal("indexedDB", {});
    vi.stubGlobal("OffscreenCanvas", undefined);
    vi.stubGlobal("document", { createElement: () => ({}) });
    expect(isLocalMattingSupported()).toBe(true);
  });

  it("forces single-threaded WASM inside Tauri WebView renderers", () => {
    vi.stubGlobal("window", {
      location: { protocol: "tauri:", href: "tauri://localhost/" },
    });
    expect(appRendererUsesSingleThreadedWasm()).toBe(true);

    vi.stubGlobal("window", {
      location: { protocol: "http:", href: "http://127.0.0.1:17633/" },
      __TAURI_INTERNALS__: {},
    });
    expect(appRendererUsesSingleThreadedWasm()).toBe(true);
  });

  it("extracts the connected foreground component touched by the object stroke", () => {
    // 4x2 alpha matte with two separated foreground islands: (0,0)-(1,0) and (3,0)-(3,1)
    const alpha = new Uint8Array([
      255, 255, 0, 255,
      0,   0,   0, 255,
    ]);
    const mask = objectStrokeMask(alpha, 4, 2, [{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    expect([...mask]).toEqual([
      255, 255, 0, 0,
      0,   0,   0, 0,
    ]);
  });
});
