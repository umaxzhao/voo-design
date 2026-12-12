import { describe, expect, it } from "vitest";
import {
  CACHE_PREFIX,
  SERVICE_WORKER_FILE,
  buildHash,
  cacheNameFor,
  manifestEntries,
  offlineShellPlugin,
  renderServiceWorker,
} from "../../scripts/offline-shell.mjs";

// The versioned app-shell service worker: the cache name tracks the complete
// emitted manifest, hashed assets are cache-first, navigations network-first.

const bundle = () => ({
  "assets/app-1.js": { type: "chunk", code: "console.log(1)" },
  "assets/app-1.css": { type: "asset", source: "body{margin:0}" },
  "index.html": { type: "asset", source: "<html>a</html>" },
  "sw.js": { type: "asset", source: "generated" },
  "assets/app-1.js.map": { type: "asset", source: "{}" },
});

describe("offline app shell", () => {
  it("keys the cache by a deterministic build hash", () => {
    const entries = manifestEntries(bundle());
    // The generated worker and source maps are not part of the shell.
    expect(entries.map(({ fileName }) => fileName)).toEqual([
      "assets/app-1.css", "assets/app-1.js", "index.html",
    ]);
    const hash = buildHash(entries);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(buildHash([...entries].reverse())).toBe(hash);
    expect(cacheNameFor(hash)).toBe(`${CACHE_PREFIX}${hash.slice(0, 16)}`);

    const changed = entries.map((entry) =>
      entry.fileName === "index.html" ? { ...entry, source: "<html>b</html>" } : entry);
    expect(buildHash(changed)).not.toBe(hash);
  });

  it("generates cache-first assets, network-first navigation and cache cleanup", () => {
    const cacheName = cacheNameFor(buildHash(manifestEntries(bundle())));
    const source = renderServiceWorker({ cacheName, assets: ["./index.html", "./assets/app-1.js"] });
    expect(source).toContain(`const CACHE = "${cacheName}"`);
    expect(source).toContain('"./assets/app-1.js"');
    expect(source).toContain('"./index.html"');
    expect(source).toContain("self.skipWaiting()");
    expect(source).toContain("self.clients.claim()");
    expect(source).toContain("caches.keys()");
    expect(source).toContain("key !== CACHE");
    expect(source).toContain("caches.delete(key)");
    expect(source).toContain("cache.put(INDEX");
    expect(source).toContain("cache.match(INDEX)");
    expect(source).toContain('request.mode === "navigate"');
    expect(source).toContain("cacheFirst(request)");
    expect(source).toContain("networkFirst(request)");
    expect(() => renderServiceWorker({ cacheName: "other", assets: ["./index.html"] }))
      .toThrow(/Invalid offline shell cache name/);
    expect(() => renderServiceWorker({ cacheName, assets: ["./assets/app-1.js"] }))
      .toThrow(/requires \.\/index\.html/);
  });

  it("writes sw.js from the final output tree", async () => {
    const plugin = offlineShellPlugin();
    plugin.configResolved({ publicDir: false });
    let emitted = null;
    await plugin.generateBundle.call({ emitFile: (file) => { emitted = file; } }, {}, bundle());
    expect(emitted.fileName).toBe(SERVICE_WORKER_FILE);
    expect(emitted.source).toContain('"./assets/app-1.js"');
    expect(emitted.source).toContain('"./index.html"');
    expect(emitted.source).not.toContain("app-1.js.map");
    expect(emitted.source).toMatch(/const CACHE = "voo-shell-[0-9a-f]{16}"/);
    const injected = plugin.transformIndexHtml.handler();
    expect(injected[0].attrs["data-voo-offline-shell"]).toBe("registration");
  });
});
