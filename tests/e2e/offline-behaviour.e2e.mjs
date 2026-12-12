// Offline behaviour: reload the editor with the network disabled, then check
// whether an already-loaded editor can still open a local document.
//
//   node tests/e2e/offline-behaviour.e2e.mjs
//
// The reload result is recorded rather than assumed: with no service worker
// the app shell cannot come back offline, but the test only fails when the
// reload neither boots nor reports an error, or when local file opening fails.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUTPUT_DIR = process.env.VOO_OFFLINE_OUTPUT_DIR || join(ROOT, "visual-report/offline-behaviour");
const LOCAL_FIXTURE = join(ROOT, "tests/fixtures/roundtrip/poster-1.psd");
const VIEWPORT = { width: 1440, height: 900 };
const BROWSERS = ["chromium", "webkit", "firefox"];

async function collect(browserName) {
  const record = {
    browser: browserName,
    serviceWorkers: null,
    cacheKeys: [],
    offlineReload: null,
    localDocument: null,
    consoleErrors: [],
    fixtureError: null,
  };
  try {
  await withEditorBrowser(async ({ page }) => {
    page.setDefaultTimeout(20_000);
    page.on("console", (message) => {
      if (message.type() === "error") record.consoleErrors.push(message.text().slice(0, 300));
    });
    record.serviceWorkers = await page.evaluate(async () => (
      await navigator.serviceWorker?.getRegistrations?.() ?? []
    ).length);
    record.cacheKeys = await page.evaluate(async () => (
      typeof caches === "undefined" ? [] : caches.keys()
    ));

    // 1. Open a local document while the network is disabled. Warm the lazy
    // import graph online first: with the network off, a dev-server chunk that
    // was never requested cannot load, which is a harness artifact rather than
    // an app offline failure.
    const importLocal = async () => {
      // Keep the local-file path testable in Chromium instead of the native picker.
      await page.evaluate(() => { window.showOpenFilePicker = undefined; });
      const chooserReady = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: /^Import project file/ }).click();
      const chooser = await chooserReady;
      await chooser.setFiles(LOCAL_FIXTURE);
      await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.some((node) => node.name === "Artwork"), null, { timeout: 60_000 });
    };
    await importLocal();
    await page.evaluate(() => {
      const editor = window.__vooEditor;
      editor.setDoc({ ...editor.getDocument(), nodes: [] });
    });
    await page.context().setOffline(true);
    try {
      await importLocal();
      record.localDocument = {
        ok: true,
        nodes: await page.evaluate(() => window.__vooEditor.getDocument().nodes.length),
      };
      await mkdir(OUTPUT_DIR, { recursive: true });
      await page.screenshot({ path: join(OUTPUT_DIR, `${browserName}-offline-local-open.png`) });
    } catch (error) {
      record.localDocument = { ok: false, error: String(error).split("\n")[0] };
    } finally {
      await page.context().setOffline(false);
    }

    // 2. Cold reload with the network disabled; run last because a failed
    // reload replaces the page with the browser's error page.
    await page.context().setOffline(true);
    try {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 10_000 });
      const booted = await page.evaluate(() => Boolean(document.querySelector('[data-testid="editor-top-bar"]'))).catch(() => false);
      record.offlineReload = { blocked: false, booted };
    } catch (error) {
      record.offlineReload = { blocked: true, error: String(error).split("\n")[0] };
    } finally {
      await page.context().setOffline(false).catch(() => {});
    }
  }, { browserName, viewport: VIEWPORT });
  } catch (error) {
    // The browser error page after a failed offline reload can raise a
    // SecurityError (localStorage is unavailable there); keep it as evidence
    // instead of failing the run for an expected page state.
    record.fixtureError = String(error).split("\n")[0];
  }

  if (record.offlineReload.blocked === false && !record.offlineReload.booted) {
    throw new Error(`${browserName}: offline reload neither booted nor reported an error`);
  }
  if (!record.localDocument.ok) {
    throw new Error(`${browserName}: opening a local document offline failed: ${record.localDocument.error}`);
  }
  return record;
}

const results = [];
for (const browserName of BROWSERS) {
  results.push(await collect(browserName));
}

process.stdout.write("\n| Browser | Service workers | App-shell caches | Offline reload | Local document while offline |\n| --- | --- | --- | --- | --- |\n");
for (const result of results) {
  const reload = result.offlineReload.blocked
    ? `blocked: ${result.offlineReload.error}`
    : `booted: ${result.offlineReload.booted}`;
  const caches = result.cacheKeys.length ? result.cacheKeys.join(", ") : "none";
  process.stdout.write(`| ${result.browser} | ${result.serviceWorkers} | ${caches} | ${reload} | ${result.localDocument.ok ? `pass (${result.localDocument.nodes} nodes)` : "fail"} |\n`);
}
process.stdout.write(`\n${JSON.stringify(results, null, 2)}\n`);
process.stdout.write(`\nScreenshots: ${OUTPUT_DIR}\n`);
