// Offline app shell: prove a cold reload works offline after one online visit,
// then prove a second build replaces the old versioned cache.
//
//   node tests/e2e/offline-app-shell.e2e.mjs
//
// The fixture is a real Vite build with the production plugin, served over
// localhost (a secure context), so the generated worker and registration code
// are the same ones the editor build uses.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "vite";
import { offlineShellPlugin, RELOAD_PROMPT_ID } from "../../scripts/offline-shell.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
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
    build: { outDir, emptyOutDir: true, copyPublicDir: false },
  });
  const worker = await readFile(join(outDir, "sw.js"), "utf8");
  const cache = worker.match(/const CACHE = "([^"]+)";/)?.[1];
  assert.ok(cache, "generated worker has a versioned cache name");
  const html = await readFile(join(outDir, "index.html"), "utf8");
  assert.match(html, /data-voo-offline-shell="registration"/, "index.html registers the shell");
  return { cache };
}

const root = await realpath(await mkdtemp(join(tmpdir(), "voo-offline-shell-")));
const outDir = join(root, "dist");
let server;
let origin;
let browser;
try {
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "index.html"), `<!doctype html>
<html><head><meta charset="utf-8"><title>Offline shell fixture</title></head>
<body><main id="app"></main><script type="module" src="./src/main.js"></script></body></html>
`);
  await writeFile(join(root, "src/style.css"), "body { margin: 0; font-family: monospace; }\n");

  const first = await buildFixture({ root, outDir, label: "build one" });
  ({ server, origin } = await startServer(outDir));
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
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
  process.stdout.write(`online visit: ${first.cache} with ${precached.length} precached URLs\n`);

  // Cold reload with the network disabled is served by the shell cache.
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  assert.equal(await page.locator("#app").textContent(), "build one");
  process.stdout.write("offline cold reload after one online visit: build one\n");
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
  await page.waitForFunction(async (expected) => {
    const keys = await caches.keys();
    return keys.length === 1 && keys[0] === expected;
  }, second.cache);
  process.stdout.write(`new build: ${second.cache} replaced ${first.cache}; reload prompt shown\n`);

  // The prompt reloads into the new build, and that build also works offline.
  await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }), prompt.getByRole("button", { name: "Reload" }).click()]);
  await page.locator("#app").filter({ hasText: "build two" }).waitFor();
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  assert.equal(await page.locator("#app").textContent(), "build two");
  process.stdout.write("offline cold reload after the update: build two\n");
  await context.setOffline(false);
  await context.close();
  process.stdout.write("offline app shell e2e passed\n");
} finally {
  await browser?.close().catch(() => {});
  if (server) await new Promise((resolveClose) => server.close(resolveClose));
  await rm(root, { recursive: true, force: true });
}
