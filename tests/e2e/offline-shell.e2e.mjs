// Offline app shell end-to-end: build the real editor with VITE_OFFLINE_SHELL=1,
// serve it, visit once online, go offline and cold-reload, then publish a second
// build and check that the old cache is replaced and the reload prompt appears.
//
//   node tests/e2e/offline-shell.e2e.mjs
//
// Uses two real Vite builds, so it is slower than the other browser smokes.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium, webkit } from "playwright";

const execFileAsync = promisify(execFile);
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const VITE_BIN = join(ROOT, "node_modules/vite/bin/vite.js");
const OUTPUT_DIR = process.env.VOO_OFFLINE_SHELL_OUTPUT_DIR || join(ROOT, "visual-report/offline-shell");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
};

async function buildEditor(buildId, outDir) {
  await execFileAsync(process.execPath, [
    VITE_BIN, "build", "--outDir", outDir, "--emptyOutDir", "--logLevel", "error",
  ], {
    cwd: ROOT,
    env: { ...process.env, VITE_OFFLINE_SHELL: "1", VOO_OFFLINE_BUILD_ID: buildId },
    maxBuffer: 32 * 1024 * 1024,
  });
  const worker = await readFile(join(outDir, "sw.js"), "utf8");
  const cache = /const CACHE = "([^"]+)"/.exec(worker)?.[1];
  if (!cache) throw new Error(`Build ${buildId} did not emit a versioned cache`);
  return { outDir, worker, cache };
}

/** Static server with a mutable root, so a second build can replace the first on one origin. */
async function startServer(rootRef) {
  const server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
    const target = normalize(join(rootRef.dir, pathname.endsWith("/") ? `${pathname}index.html` : pathname));
    if (!target.startsWith(rootRef.dir + sep) && target !== rootRef.dir) {
      response.writeHead(403).end();
      return;
    }
    try {
      const info = await stat(target);
      if (info.isDirectory()) throw new Error("directory");
      const body = await readFile(target);
      response.writeHead(200, {
        "content-type": MIME[extname(target)] ?? "application/octet-stream",
        // No HTTP cache: the service worker must be the only offline source.
        "cache-control": "no-store",
      });
      response.end(body);
    } catch {
      // SPA fallback for client routes.
      response.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-store" });
      response.end(await readFile(join(rootRef.dir, "index.html")));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}`, rootRef };
}

const BOOT_SELECTOR = '[data-testid="editor-top-bar"], .welcome-dashboard';
// Wait for React to paint the shell; domcontentloaded alone is too early on WebKit.
const booted = (page, timeout = 30_000) => page
  .waitForFunction((selector) => Boolean(document.querySelector(selector)), BOOT_SELECTOR, { timeout })
  .then(() => true)
  .catch(() => false);

async function runBrowser(browserType, environment, first, second) {
  const origin = environment.origin;
  const browser = await browserType.launch({ headless: true });
  const record = { browser: browserType.name(), controller: false, offlineReload: false, updatePrompt: false, cacheReplaced: false };
  process.stdout.write(`${record.browser}: started\n`);
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);
    await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 120_000 });
    record.controller = true;
    const cachesAfterVisit = await page.evaluate(() => caches.keys());
    if (!cachesAfterVisit.includes(first.cache)) throw new Error(`First build cache missing: ${cachesAfterVisit}`);

    // Cold reload with the network disabled: index.html is network-first with a
    // cache fallback, every hashed asset is cache-first.
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
    record.offlineReload = await booted(page);
    await page.screenshot({ path: join(OUTPUT_DIR, `${record.browser}-offline-reload.png`) });
    await context.setOffline(false);
    process.stdout.write(`${record.browser}: controller=${record.controller} offlineReload=${record.offlineReload}\n`);
    if (!record.offlineReload) throw new Error(`${record.browser}: cold offline reload did not boot the editor`);

    // Publish build B on the same origin and reload online.
    {
      const controllerBefore = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
      if (!controllerBefore) throw new Error("No controller before the update");
      environment.rootRef.dir = second.outDir;
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-offline-update]").waitFor({ timeout: 60_000 });
      record.updatePrompt = true;
      await page.locator("[data-offline-update] button").click();
      await page.waitForLoadState("domcontentloaded");
      // Check after the old client is gone: an in-flight request from the old
      // page can briefly recreate the old cache between cleanup and reload.
      await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="editor-top-bar"]') || document.querySelector(".welcome-dashboard")));
      const cachesAfterUpdate = await page.evaluate(() => caches.keys());
      record.cacheReplaced = cachesAfterUpdate.includes(second.cache) && !cachesAfterUpdate.includes(first.cache);
      if (!record.cacheReplaced) throw new Error(`Old cache not replaced: ${cachesAfterUpdate}`);
      await context.setOffline(true);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
      if (!await booted(page)) throw new Error("Reloaded second build did not boot offline");
      await context.setOffline(false);
    }
    await context.close();
  } finally {
    await browser.close();
  }
  return record;
}

const workDir = await mkdtemp(join(tmpdir(), "voo-offline-shell-"));
await mkdir(OUTPUT_DIR, { recursive: true });
let server;
try {
  const first = await buildEditor("first", join(workDir, "build-a"));
  const second = await buildEditor("second", join(workDir, "build-b"));
  const rootRef = { dir: first.outDir };
  const environment = await startServer(rootRef);
  server = environment.server;
  const records = [];
  for (const browserType of [chromium, webkit]) {
    rootRef.dir = first.outDir;
    records.push(await runBrowser(browserType, environment, first, second));
  }
  process.stdout.write("\n| Browser | SW controller | Cold offline reload | Update prompt | Cache replaced |\n| --- | --- | --- | --- | --- |\n");
  for (const record of records) {
    process.stdout.write(`| ${record.browser} | ${record.controller ? "yes" : "no"} | ${record.offlineReload ? "pass" : "fail"} | ${record.updatePrompt ? "pass" : "n/a"} | ${record.cacheReplaced ? "pass" : "n/a"} |\n`);
  }
  process.stdout.write(`\nBuild A cache: ${first.cache}\nBuild B cache: ${second.cache}\nScreenshots: ${OUTPUT_DIR}\n`);
} finally {
  server?.close();
  await rm(workDir, { recursive: true, force: true });
}
