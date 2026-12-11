// Offline app shell: prove a cold reload works offline after one online visit,
// then prove a second build replaces the old versioned cache.
//
//   node tests/e2e/offline-app-shell.e2e.mjs
//
// The fixture is a real Vite build with the production plugin, served over
// localhost (a secure context), so the generated worker and registration code
// are the same ones the editor build uses. Runs in Chromium, WebKit and Firefox.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { build } from "vite";
import { offlineShellPlugin, RELOAD_PROMPT_ID } from "../../scripts/offline-shell.mjs";

const BROWSERS = [["chromium", chromium], ["webkit", webkit], ["firefox", firefox]];
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

function startServer(root) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
      const file = resolve(root, `.${normalize(pathname.endsWith("/") ? `${pathname}index.html` : pathname)}`);
      if (!file.startsWith(`${resolve(root)}/`)) throw new Error("outside root");
      const body = await readFile(file);
      response.writeHead(200, {
        "content-type": MIME[extname(file)] || "application/octet-stream",
        "cache-control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("not found");
    }
  });
  return new Promise((resolveServer, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolveServer({ server, origin: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function buildFixture({ root, outDir, label }) {
  await writeFile(join(root, "src/main.js"), `import "./style.css";\ndocument.querySelector("#app").textContent = ${JSON.stringify(label)};\n`);
  await build({
    configFile: false,
    root,
    base: "./",
    logLevel: "silent",
    plugins: [offlineShellPlugin()],
    build: { outDir, emptyOutDir: true, copyPublicDir: true },
  });
  const worker = await readFile(join(outDir, "sw.js"), "utf8");
  const cache = worker.match(/const CACHE = "([^"]+)";/)?.[1];
  assert.ok(cache, "generated worker has a versioned cache name");
  const html = await readFile(join(outDir, "index.html"), "utf8");
  assert.match(html, /data-voo-offline-shell="registration"/, "index.html registers the shell");
  return { cache };
}

async function runBrowser(name, browserType, { root, outDir, origin }) {
  const result = { browser: name, offlineReload: false, replaced: false, prompt: false, updatedOffline: false };
  let browser;
  let context;
  try {
    const first = await buildFixture({ root, outDir, label: "build one" });
    browser = await browserType.launch({ headless: true });
    context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);

    // One online visit installs and activates the shell.
    await page.goto(`${origin}/`, { waitUntil: "load" });
    assert.equal(await page.locator("#app").textContent(), "build one");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    assert.equal(await page.locator(`#${RELOAD_PROMPT_ID}`).count(), 0, "first claim does not prompt a reload");
    assert.deepEqual(await page.evaluate(() => caches.keys()), [first.cache]);
    const precached = await page.evaluate(async (cacheName) => {
      const cache = await caches.open(cacheName);
      return (await cache.keys()).map((request) => new URL(request.url).pathname);
    }, first.cache);
    assert.ok(precached.includes("/index.html"), "index.html is precached");
    assert.ok(precached.some((path) => path.startsWith("/assets/") && path.endsWith(".js")), "hashed JS is precached");
    assert.ok(precached.some((path) => path.startsWith("/assets/") && path.endsWith(".css")), "hashed CSS is precached");
    assert.ok(precached.includes("/boot.png"), "boot icon from public is precached");
    assert.ok(precached.includes("/boot-font.woff2"), "boot font from public is precached");
    result.precached = precached.length;

    // Cold reload with the network disabled is served by the shell cache.
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("#app").textContent(), "build one");
    result.offlineReload = true;
    await context.setOffline(false);

    // A second build has new hashed assets, so its cache name must differ.
    const second = await buildFixture({ root, outDir, label: "build two" });
    assert.notEqual(second.cache, first.cache, "a new build produces a new cache key");
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration.update();
    });
    const prompt = page.locator(`#${RELOAD_PROMPT_ID}`);
    await prompt.waitFor();
    result.prompt = true;
    await page.evaluate(() => {
      window.__vooReadCacheKeys = () => caches.keys().then((keys) => { window.__vooCacheKeys = keys; });
    });
    await page.waitForFunction((expected) => {
      window.__vooReadCacheKeys?.();
      const keys = window.__vooCacheKeys;
      return Array.isArray(keys) && keys.length === 1 && keys[0] === expected;
    }, second.cache, { timeout: 10000 });
    result.replaced = true;

    // The prompt reloads into the new build, and that build also works offline.
    await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }), prompt.getByRole("button", { name: "Reload" }).click()]);
    await page.locator("#app").filter({ hasText: "build two" }).waitFor();
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("#app").textContent(), "build two");
    result.updatedOffline = true;
    await context.setOffline(false);
  } catch (error) {
    result.error = String(error).split("\n")[0];
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
  }
  return result;
}

const root = await realpath(await mkdtemp(join(tmpdir(), "voo-offline-shell-")));
const outDir = join(root, "dist");
let server;
let origin;
try {
  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "public"), { recursive: true });
  await writeFile(join(root, "public/boot.png"), "boot icon");
  await writeFile(join(root, "public/boot-font.woff2"), "boot font");
  await writeFile(join(root, "index.html"), `<!doctype html>
<html><head><meta charset="utf-8"><title>Offline shell fixture</title><link rel="icon" href="./boot.png"></head>
<body><main id="app"></main><script type="module" src="./src/main.js"></script></body></html>
`);
  await writeFile(join(root, "src/style.css"), "@font-face { font-family: Boot; src: url(../boot-font.woff2); }\nbody { margin: 0; font-family: monospace; }\n");
  await buildFixture({ root, outDir, label: "build one" });
  ({ server, origin } = await startServer(outDir));

  const results = [];
  for (const [name, browserType] of BROWSERS) results.push(await runBrowser(name, browserType, { root, outDir, origin }));

  process.stdout.write("\n| Browser | Precache | Offline reload | New cache | Reload prompt | Updated build offline |\n");
  process.stdout.write("| --- | --- | --- | --- | --- | --- |\n");
  for (const result of results) {
    process.stdout.write(`| ${result.browser} | ${result.precached ?? "fail"} URLs | ${result.offlineReload ? "pass" : "fail"} | ${result.replaced ? "pass" : "fail"} | ${result.prompt ? "pass" : "fail"} | ${result.updatedOffline ? "pass" : "fail"} |\n`);
  }
  for (const result of results) if (result.error) process.stdout.write(`${result.browser}: ${result.error}\n`);
  if (results.some((result) => !result.updatedOffline)) process.exitCode = 1;
  else process.stdout.write("\noffline app shell e2e passed in all browsers\n");
} finally {
  if (server) await new Promise((resolveClose) => server.close(resolveClose));
  await rm(root, { recursive: true, force: true });
}
