// Browser compatibility smoke for the editor.
//
// One minimal real-interaction flow per engine (Chromium, WebKit, Firefox):
// open a document, draw a rectangle with the pointer, select and move it,
// undo the move, and export a PNG. Records the flow result, console errors
// and screenshots for the matrix in docs/qa/browser-compat.md.
//
//   node tests/e2e/browser-compat.e2e.mjs
//
// Exits 1 when any engine cannot finish the flow; the failing step and the
// collected errors are printed so the bug can be filed instead of hidden.
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUTPUT_DIR = process.env.VOO_BROWSER_COMPAT_OUTPUT_DIR || join(ROOT, "visual-report/browser-compat");
const FIG_FIXTURE = join(ROOT, "tests/fixtures/roundtrip/layout-1.fig");
const PSD_FIXTURE = join(ROOT, "tests/fixtures/roundtrip/poster-1.psd");
const UNDO = process.platform === "darwin" ? "Meta+z" : "Control+z";
// Desktop engines plus the 390x844 touch layout used by mobile Safari.
const PROFILES = [
  { id: "desktop", browsers: ["chromium", "webkit", "firefox"], viewport: { width: 1440, height: 900 }, context: {} },
  { id: "mobile-390", browsers: ["chromium", "webkit"], viewport: { width: 390, height: 844 }, context: { isMobile: true, hasTouch: true } },
];

/** Screen position of a document-space point, mapped through the artboard box. */
const canvasPoint = (page, x, y) => page.evaluate(({ x, y }) => {
  const board = document.querySelector("[data-editor-artboard]");
  if (!board) throw new Error("Editor artboard is not mounted");
  const bounds = board.getBoundingClientRect();
  const doc = window.__vooEditor.getDocument();
  return {
    x: bounds.left + x * bounds.width / doc.width,
    y: bounds.top + y * bounds.height / doc.height,
  };
}, { x, y });

const nodeById = (page, id) => page.evaluate((nodeId) => (
  window.__vooEditor.getDocument().nodes.find((node) => node.id === nodeId) ?? null
), id);

/** Title-bar export, falling back to the overflow menu on narrow layouts. */
async function openExportDialog(page) {
  const desktopExport = page.getByTestId("titlebar-export");
  if (await desktopExport.isVisible()) {
    await desktopExport.click();
  } else {
    await page.getByTestId("editor-top-bar-actions").getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
  }
  const dialog = page.getByTestId("design-export-dialog");
  await dialog.waitFor();
  await dialog.getByTestId("file-mode-export").click();
  return dialog;
}

/** Title-bar import, falling back to the overflow menu on narrow layouts. */
async function openImport(page) {
  const desktopImport = page.getByRole("button", { name: /^Open file/ });
  if (await desktopImport.isVisible()) {
    await desktopImport.click();
  } else {
    await page.getByTestId("editor-top-bar-actions").getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Open", exact: true }).click();
  }
}

/** Import a fixture through the file chooser and wait for a known imported node. */
async function importFixture(page, file, expectedNodeName) {
  // Force the <input type=file> path so Chromium behaves like the other
  // engines instead of opening the native File System Access picker.
  await page.evaluate(() => { window.showOpenFilePicker = undefined; });
  const chooserReady = page.waitForEvent("filechooser");
  await openImport(page);
  const chooser = await chooserReady;
  await chooser.setFiles(file);
  await page.waitForFunction((name) => window.__vooEditor?.getDocument().nodes.some((node) => node.name === name), expectedNodeName, { timeout: 60_000 });
}

async function runFlow(page, { browserName, profileId }, screenshots) {
  const shot = async (label) => {
    const file = `${profileId}-${browserName}-${label}.png`;
    await page.screenshot({ path: join(OUTPUT_DIR, file) });
    screenshots.push(file);
  };
  const steps = {};
  const step = async (name, action) => {
    try {
      await action();
      steps[name] = "pass";
      return steps[name];
    } catch (error) {
      error.steps = { ...steps, [name]: "fail" };
      error.message = `${name}: ${error.message}`;
      throw error;
    }
  };

  await step("open", async () => {
    const state = await page.evaluate(() => ({
      documentId: window.__vooStore?.activeDocumentId,
      hasEditor: Boolean(window.__vooEditor),
    }));
    if (!state.documentId || !state.hasEditor) throw new Error(`Document did not open: ${JSON.stringify(state)}`);
  });

  const before = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map((node) => node.id));
  let drawn;
  await step("draw", async () => {
    await page.keyboard.press("Escape");
    const origin = await canvasPoint(page, 100, 100);
    const corner = await canvasPoint(page, 300, 240);
    await page.keyboard.press("r");
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(corner.x, corner.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction((known) => window.__vooEditor.getDocument().nodes.some((node) => !known.includes(node.id)), before);
    drawn = await page.evaluate((known) => window.__vooEditor.getDocument().nodes.find((node) => !known.includes(node.id)), before);
    if (!drawn || drawn.width <= 0 || drawn.height <= 0) throw new Error(`Rectangle was not created: ${JSON.stringify(drawn)}`);
  });
  await shot("drawn");

  await step("select", async () => {
    await page.keyboard.press("v");
    const centre = await canvasPoint(page, drawn.x + drawn.width / 2, drawn.y + drawn.height / 2);
    await page.mouse.click(centre.x, centre.y);
    await page.waitForFunction((id) => window.__vooEditor.getSelectedIds?.().includes(id), drawn.id);
  });

  await step("move", async () => {
    // Let the click's selection settle before pressing again, otherwise the
    // second press can be treated as a double-click.
    await page.waitForTimeout(250);
    const centre = await canvasPoint(page, drawn.x + drawn.width / 2, drawn.y + drawn.height / 2);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + 60, centre.y + 40, { steps: 12 });
    await page.mouse.up();
    await page.evaluate(() => window.__vooEditor.flushTransforms?.());
    await page.waitForFunction(({ id, x }) => {
      const node = window.__vooEditor.getDocument().nodes.find((entry) => entry.id === id);
      return node && Math.abs(node.x - x) > 1;
    }, { id: drawn.id, x: drawn.x });
  });
  await shot("moved");

  await step("undo", async () => {
    const moved = await nodeById(page, drawn.id);
    await page.keyboard.press(UNDO);
    await page.waitForFunction(({ id, x }) => {
      const node = window.__vooEditor.getDocument().nodes.find((entry) => entry.id === id);
      return node && Math.abs(node.x - x) <= 1;
    }, { id: drawn.id, x: drawn.x });
    if (Math.abs(moved.x - drawn.x) <= 1) throw new Error("Move did not change x before undo");
  });

  await step("export-png", async () => {
    const dialog = await openExportDialog(page);
    await dialog.getByRole("button", { name: /^PNG/ }).click();
    await shot("export-dialog");
    const downloadReady = page.waitForEvent("download", { timeout: 60_000 });
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadReady;
    const file = `${profileId}-${browserName}-export.png`;
    await download.saveAs(join(OUTPUT_DIR, file));
    screenshots.push(file);
  });

  await step("import-fig", () => importFixture(page, FIG_FIXTURE, "Card"));
  await shot("imported-fig");

  await step("export-svg", async () => {
    const dialog = await openExportDialog(page);
    await dialog.getByRole("button", { name: "SVG", exact: true }).click();
    const downloadReady = page.waitForEvent("download", { timeout: 60_000 });
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadReady;
    const file = `${profileId}-${browserName}-export.svg`;
    await download.saveAs(join(OUTPUT_DIR, file));
    screenshots.push(file);
    const content = await readFile(join(OUTPUT_DIR, file), "utf8");
    if (!/<svg[\s>]/.test(content)) throw new Error("SVG export did not produce an SVG document");
  });

  await step("import-psd", () => importFixture(page, PSD_FIXTURE, "Artwork"));
  await shot("imported-psd");

  await step("persist-assets", async () => {
    // The PSD's picture layers were written to IndexedDB by putImage; read them
    // back in the real engine to prove the stored bytes resolve to Blobs.
    const stored = await page.evaluate(async () => {
      const ids = [...new Set(window.__vooEditor.getDocument().nodes
        .map((node) => node.imageId)
        .filter(Boolean))];
      const { getImageBlobMap } = await import("/src/canvas/store/db.js");
      const blobs = await getImageBlobMap(ids);
      return ids.map((id) => {
        const blob = blobs.get(id);
        return blob ? { id, size: blob.size, type: blob.type } : { id, missing: true };
      });
    });
    if (!stored.length) throw new Error("Imported PSD has no image assets");
    const missing = stored.filter((item) => item.missing || !item.size);
    if (missing.length) throw new Error(`Assets missing from IndexedDB: ${JSON.stringify(missing)}`);
  });

  await step("export-pdf", async () => {
    const dialog = await openExportDialog(page);
    await dialog.getByRole("button", { name: "PDF (raster)", exact: true }).click();
    const downloadReady = page.waitForEvent("download", { timeout: 60_000 });
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadReady;
    const file = `${profileId}-${browserName}-export.pdf`;
    await download.saveAs(join(OUTPUT_DIR, file));
    screenshots.push(file);
    const content = await readFile(join(OUTPUT_DIR, file));
    if (!content.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("PDF export did not produce a PDF document");
  });

  return steps;
}

const results = [];
await mkdir(OUTPUT_DIR, { recursive: true });
for (const profile of PROFILES) {
  for (const browserName of profile.browsers) {
    const label = `${profile.id}:${browserName}`;
    const consoleErrors = [];
    const pageErrors = [];
    const screenshots = [];
    let steps = {};
    let failure = null;
    const startedAt = Date.now();
    try {
      await withEditorBrowser(async ({ page }) => {
        page.setDefaultTimeout(20_000);
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push(message.text());
        });
        page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
        steps = await runFlow(page, { browserName, profileId: profile.id }, screenshots);
      }, { browserName, viewport: profile.viewport, ...profile.context });
    } catch (error) {
      steps = error.steps ?? steps;
      failure = String(error).split("\n").slice(0, 6).join("\n");
    }
    results.push({
      profile: profile.id,
      browser: browserName,
      flow: failure ? "fail" : "pass",
      steps,
      consoleErrors,
      pageErrors,
      screenshots,
      durationSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      failure,
    });
    process.stdout.write(`${label}: ${failure ? "FAIL" : "PASS"} ${JSON.stringify(steps)} ${results.at(-1).durationSeconds}s\n`);
    for (const error of consoleErrors) process.stdout.write(`  console: ${error.slice(0, 300)}\n`);
    for (const error of pageErrors) process.stdout.write(`  page: ${error.slice(0, 300)}\n`);
    if (failure) process.stdout.write(`  ${failure.replaceAll("\n", "\n  ")}\n`);
  }
}

process.stdout.write("\n| Profile | Browser | Flow | Steps | Console errors | Screenshots |\n| --- | --- | --- | --- | --- | --- |\n");
for (const result of results) {
  const steps = Object.entries(result.steps).map(([name, state]) => `${name}:${state}`).join(", ") || "none";
  process.stdout.write(`| ${result.profile} | ${result.browser} | ${result.flow} | ${steps} | ${result.consoleErrors.length + result.pageErrors.length} | ${result.screenshots.length} |\n`);
}
process.stdout.write(`\n${JSON.stringify(results, null, 2)}\n`);
process.stdout.write(`Screenshots: ${OUTPUT_DIR}\n`);
if (results.some((result) => result.flow === "fail")) process.exitCode = 1;
