import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildServiceWorker,
  offlineShellCacheName,
  offlineShellPlugin,
  offlineShellVersion,
} from "../../scripts/offline-shell.mjs";

describe("offline app shell", () => {
  it("keys the cache by a deterministic build hash", () => {
    const base = { files: ["assets/app-1.js", "index.html"], index: "<html>a</html>" };
    const version = offlineShellVersion(base);
    expect(version).toMatch(/^[0-9a-f]{12}$/);
    expect(offlineShellVersion(base)).toBe(version);
    expect(offlineShellVersion({ ...base, buildId: "two" })).not.toBe(version);
    expect(offlineShellVersion({ ...base, index: "<html>b</html>" })).not.toBe(version);
    expect(offlineShellCacheName(version)).toBe(`voo-shell-${version}`);
  });

  it("generates cache-first assets, network-first navigation and cache cleanup", () => {
    const source = buildServiceWorker({ version: "abc123", assets: ["assets/app-1.js", "index.html"] });
    expect(source).toContain('const CACHE = "voo-shell-abc123"');
    expect(source).toContain('"assets/app-1.js"');
    expect(source).toContain('"index.html"');
    expect(source).toContain("self.skipWaiting()");
    expect(source).toContain("self.clients.claim()");
    expect(source).toContain("caches.keys()");
    expect(source).toContain("key !== CACHE");
    expect(source).toContain("caches.delete(key)");
    expect(source).toContain('cache.put("index.html"');
    expect(source).toContain('cache.match("index.html")');
    expect(source).toContain('request.mode === "navigate"');
    expect(source).toContain("cacheFirst(request)");
    expect(source).toContain("networkFirst(request)");
  });

  it("writes sw.js from the final output tree and skips optional content", async () => {
    const directory = await mkdtemp(join(tmpdir(), "voo-offline-shell-"));
    try {
      await mkdir(join(directory, "assets"), { recursive: true });
      await mkdir(join(directory, "community"), { recursive: true });
      await writeFile(join(directory, "index.html"), "<html>shell</html>");
      await writeFile(join(directory, "assets/app-1.js"), "console.log(1)");
      await writeFile(join(directory, "community/cover.png"), "not in the shell");
      const plugin = offlineShellPlugin({ enabled: true, buildId: "unit" });
      plugin.configResolved({ root: directory, build: { outDir: ".", write: true } });
      await plugin.closeBundle();
      const source = await readFile(join(directory, "sw.js"), "utf8");
      expect(source).toContain('"assets/app-1.js"');
      expect(source).toContain('"index.html"');
      expect(source).not.toContain("community/cover.png");
      expect(source).toMatch(/const CACHE = "voo-shell-[0-9a-f]{12}"/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
