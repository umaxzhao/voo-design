import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  bootPublicReferences,
  buildHash,
  cacheNameFor,
  CACHE_PREFIX,
  isOfflineShellEnabled,
  manifestEntries,
  offlineShellPlugin,
  publicAssetPath,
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

  it("emits the worker from the manifest and injects the registration", async () => {
    const emitted = [];
    const plugin = offlineShellPlugin();
    expect(plugin.apply).toBe("build");
    await plugin.generateBundle.call({ emitFile: (file) => emitted.push(file) }, {}, BUNDLE);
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

  it("precaches public boot assets referenced by HTML/CSS and includes them in the version", async () => {
    const publicDir = await realpath(await mkdtemp(join(tmpdir(), "voo-offline-public-")));
    try {
      await mkdir(join(publicDir, "fonts"), { recursive: true });
      await mkdir(join(publicDir, "community"), { recursive: true });
      await mkdir(join(publicDir, "models"), { recursive: true });
      await writeFile(join(publicDir, "voo-app-icon.png"), "icon");
      await writeFile(join(publicDir, "fonts/intel.woff2"), "font one");
      await writeFile(join(publicDir, "community/unused.png"), "unused");
      await writeFile(join(publicDir, "models/model.onnx"), "model");
      const bundle = {
        "index.html": { type: "asset", source: '<link rel="icon" href="./voo-app-icon.png"><script type="module" src="./assets/index-a.js"></script>' },
        "assets/index-a.js": { type: "chunk", code: "console.log('one')" },
        "assets/index-a.css": { type: "asset", source: '@font-face { src: url("../fonts/intel.woff2"); }\n.x { background: url(../fonts/missing.woff2) }' },
      };
      const generate = async () => {
        const emitted = [];
        const plugin = offlineShellPlugin();
        plugin.configResolved({ publicDir });
        await plugin.generateBundle.call({ emitFile: (file) => emitted.push(file) }, {}, bundle);
        return emitted[0].source;
      };
      const first = await generate();
      expect(first).toContain('\"./voo-app-icon.png\"');
      expect(first).toContain('\"./fonts/intel.woff2\"');
      expect(first).not.toContain("community/unused.png");
      expect(first).not.toContain("models/model.onnx");
      expect(first).not.toContain("missing.woff2");
      await writeFile(join(publicDir, "fonts/intel.woff2"), "font two");
      expect(await generate()).not.toBe(first);
    } finally {
      await rm(publicDir, { recursive: true, force: true });
    }
  });

  it("resolves only same-origin public references", () => {
    expect(publicAssetPath("index.html", "./voo-app-icon.png")).toBe("voo-app-icon.png");
    expect(publicAssetPath("assets/index-a.css", "../fonts/intel.woff2")).toBe("fonts/intel.woff2");
    expect(publicAssetPath("assets/index-a.css", "/fonts/intel.woff2?v=1#x")).toBe("fonts/intel.woff2");
    for (const ignored of ["data:font/woff2;base64,AA", "https://example.com/a.woff2", "//example.com/a.woff2", "#icon"]) {
      expect(publicAssetPath("index.html", ignored)).toBeNull();
    }
    expect(bootPublicReferences([{ fileName: "index.html", source: '<img src="./a.png"><a href="https://x.test">x</a>' }]))
      .toEqual([{ fileName: "index.html", url: "./a.png" }, { fileName: "index.html", url: "https://x.test" }]);
  });
});
