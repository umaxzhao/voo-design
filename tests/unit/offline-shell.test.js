import { describe, expect, it } from "vitest";
import {
  buildHash,
  cacheNameFor,
  CACHE_PREFIX,
  isOfflineShellEnabled,
  manifestEntries,
  offlineShellPlugin,
  RELOAD_PROMPT_ID,
  renderRegistrationClient,
  renderServiceWorker,
  SERVICE_WORKER_FILE,
} from "../../scripts/offline-shell.mjs";

const BUNDLE = {
  "index.html": { type: "asset", source: "<!doctype html><script type=\"module\" src=\"./assets/index-a.js\"></script>" },
  "assets/index-a.js": { type: "chunk", code: "console.log('build one');" },
  "assets/index-a.css": { type: "asset", source: "body { color: black; }" },
  "assets/index-a.js.map": { type: "asset", source: "{}" },
  [SERVICE_WORKER_FILE]: { type: "asset", source: "stale generated worker" },
};

describe("offline app shell", () => {
  it("stays behind the explicit build flag", () => {
    expect(isOfflineShellEnabled({})).toBe(false);
    expect(isOfflineShellEnabled({ VOO_OFFLINE_SHELL: "0" })).toBe(false);
    expect(isOfflineShellEnabled({ VOO_OFFLINE_SHELL: "true" })).toBe(false);
    expect(isOfflineShellEnabled({ VOO_OFFLINE_SHELL: "1" })).toBe(true);
  });

  it("derives a deterministic manifest hash from the emitted assets", () => {
    const entries = manifestEntries(BUNDLE);
    expect(entries.map(({ fileName }) => fileName)).toEqual(["assets/index-a.css", "assets/index-a.js", "index.html"]);
    const reversed = [...entries].reverse();
    expect(buildHash(entries)).toBe(buildHash(reversed));
    const changed = entries.map((entry) => entry.fileName === "assets/index-a.js" ? { ...entry, source: "console.log('build two');" } : entry);
    expect(buildHash(changed)).not.toBe(buildHash(entries));
    expect(cacheNameFor(buildHash(entries))).toMatch(new RegExp(`^${CACHE_PREFIX}[0-9a-f]{16}$`));
  });

  it("generates a versioned worker with cache-first assets and a network-first navigation", () => {
    const source = renderServiceWorker({ cacheName: "voo-shell-0123456789abcdef", assets: ["./index.html", "./assets/index-a.js", "./index.html"] });
    expect(source).toContain('const CACHE = "voo-shell-0123456789abcdef"');
    expect(source.match(/const SHELL = (\[[\s\S]*?\]);/)[1]).toBe('[\n  "./assets/index-a.js",\n  "./index.html"\n]');
    expect(source).toContain("await self.skipWaiting()");
    expect(source).toContain("await self.clients.claim()");
    expect(source).toContain("key.startsWith(CACHE_PREFIX) && key !== CACHE");
    expect(source).toContain("caches.delete(key)");
    expect(source).toContain('if (request.mode === "navigate" || url.pathname.endsWith("/index.html"))');
    expect(source).toContain('fetch(request, { cache: "no-store" })');
    expect(source).toContain("const cached = await cache.match(request)");
    expect(source).toContain("event.respondWith(cacheFirst(request))");
  });

  it("rejects a shell without index.html", () => {
    expect(() => renderServiceWorker({ cacheName: "voo-shell-x", assets: ["./assets/a.js"] })).toThrow("index.html");
  });

  it("prompts an updated page to reload but not the first claim", () => {
    const source = renderRegistrationClient();
    expect(source).toContain(`document.getElementById(${JSON.stringify(RELOAD_PROMPT_ID)})`);
    expect(source).toContain("if (!hadController) { hadController = true; return; }");
    expect(source).toContain("window.location.reload()");
    expect(source).toContain('updateViaCache: "none"');
  });

  it("emits the worker from the manifest and injects the registration", () => {
    const emitted = [];
    const plugin = offlineShellPlugin();
    expect(plugin.apply).toBe("build");
    plugin.generateBundle.call({ emitFile: (file) => emitted.push(file) }, {}, BUNDLE);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({ type: "asset", fileName: SERVICE_WORKER_FILE });
    expect(emitted[0].source).toContain("./assets/index-a.js");
    expect(emitted[0].source).not.toContain("index-a.js.map");
    expect(emitted[0].source).not.toContain("stale generated worker");

    const tags = plugin.transformIndexHtml.handler();
    expect(tags).toEqual([expect.objectContaining({ tag: "script", injectTo: "body" })]);
    expect(tags[0].attrs["data-voo-offline-shell"]).toBe("registration");
    expect(tags[0].children).toContain("serviceWorker.register");
  });
});
