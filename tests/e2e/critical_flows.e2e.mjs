// Commercial critical-path checks against the running VOO preview.
// Run with: VOO_URL=http://127.0.0.1:4173/ node tests/e2e/critical_flows.e2e.mjs
// Start the loopback CLI bridge and signaling server before running this suite.
import assert from "node:assert/strict";
const results = [];
const signalingUrl = process.env.VOO_SIGNALING_URL || "ws://127.0.0.1:8787";
let browser;
let page;
let rectangle;

const signalingHost = new URL(signalingUrl).hostname;
if (!["127.0.0.1", "localhost", "[::1]"].includes(signalingHost)) {
  throw new Error("critical_flows requires VOO_SIGNALING_URL to use a loopback-only signaling service");
}

function report(name, status, reason) {
  results.push({ name, status, reason });
  process.stdout.write(`${JSON.stringify({ name, status, reason })}\n`);
}

async function flow(name, action) {
  try {
    const reason = await action();
    report(name, reason ? "SKIP" : "PASS", reason || "completed");
  } catch (error) {
    report(name, "FAIL", error?.message || String(error));
  }
}

async function requireVisible(locator, description) {
  if (!(await locator.count())) throw new Error(`${description} selector was not found`);
  await locator.first().waitFor({ state: "visible", timeout: 10000 });
  return locator.first();
}

try {
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    throw new Error("Playwright is unavailable");
  }
  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  page = await browser.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.addInitScript((url) => {
    globalThis.__VOO_SIGNALING_URL__ = url;
  }, signalingUrl);
  await page.route("https://voo.run/editor/collab-config.json", route => route.abort());
  const url = process.env.VOO_URL || "http://127.0.0.1:4173/";

  await flow("Load", async () => {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.locator(".welcome-dashboard").waitFor({ state: "visible" });
    if (pageErrors.length || consoleErrors.length) {
      throw new Error([...pageErrors, ...consoleErrors].join(" | "));
    }
    return null;
  });

  await flow("New design", async () => {
    const button = page.getByRole("button", { name: "New", exact: true });
    if (!(await button.count())) return 'Welcome "New" button is unavailable';
    await button.first().click();
    await page.waitForFunction(() => window.__vooEditor && document.querySelector('[data-testid="design-editor"] [data-open-guard]')
      ?.getAttribute("data-open-guard") === "off");
    return null;
  });

  await flow("Draw and select", async () => {
    const rectTool = page.getByRole("button", { name: "Shapes", exact: true });
    if (!(await rectTool.count())) return 'Shapes tool button is not present';
    await rectTool.first().click();
    const canvas = await requireVisible(page.locator('[data-testid="editor-pages"] canvas'), "editor canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("editor canvas has no bounds");
    await page.evaluate(() => {
      window.__draftWriteObserved = false;
      window.addEventListener("voo:draft-updated", () => { window.__draftWriteObserved = true; }, { once: true });
    });
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5, { steps: 4 });
    await page.mouse.up();
    const layers = page.getByRole("complementary", { name: "Layers" });
    if (!(await layers.count())) return 'Layers panel accessible name "Layers" is unavailable';
    await layers.waitFor({ state: "visible" });
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.some(node => node.kind === "rect"));
    rectangle = await page.evaluate(() => window.__vooEditor.getDocument().nodes.find(node => node.kind === "rect"));
    await layers.locator(`[data-layer-row-id="${rectangle.id}"] button.flex-1`).first().click();
    await page.waitForFunction(id => window.__vooEditor.getSelectedIds().includes(id), rectangle.id);
    const properties = page.locator('[data-testid="editor-properties-panel"]');
    if (!(await properties.count())) return 'Properties panel test surface is unavailable';
    await properties.waitFor({ state: "visible" });
    return null;
  });

  await flow("Undo and redo", async () => {
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    const redo = page.getByRole("button", { name: "Redo", exact: true });
    if (!(await undo.count()) || !(await redo.count())) return "Undo/Redo accessible buttons are unavailable";
    await undo.click();
    await page.waitForFunction(id => !window.__vooEditor.getNode(id), rectangle.id);
    await redo.click();
    await page.waitForFunction(id => !!window.__vooEditor.getNode(id), rectangle.id);
    return null;
  });

  await flow("Export", async () => {
    await page.keyboard.press("Control+k");
    const palette = page.getByTestId("command-palette");
    await palette.getByRole("combobox").fill("portable .zip snapshot");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      palette.getByRole("option").filter({ hasText: /portable \.zip snapshot/i }).click(),
    ]);
    if (!download.suggestedFilename().toLowerCase().endsWith(".zip")) {
      throw new Error(`download filename is not ZIP: ${download.suggestedFilename()}`);
    }
    return null;
  });

  await flow("Save", async () => {
    assert.ok(rectangle, "The draw flow must create a rectangle before reload");
    await page.waitForFunction(() => window.__draftWriteObserved, null, { timeout: 15000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Drafts", exact: true }).click();
    const draft = page.getByRole("button", { name: /Design1\.voo/ }).first();
    await draft.waitFor({ state: "visible", timeout: 20000 });
    await draft.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="design-editor"] [data-open-guard]')
      ?.getAttribute("data-open-guard") === "off", null, { timeout: 60000 });
    const restored = await page.evaluate(id => window.__vooEditor.getNode(id), rectangle.id);
    assert.ok(restored, "The same rectangle must be present after reopening the draft");
    for (const field of ["kind", "x", "y", "width", "height", "fill"]) assert.deepEqual(restored[field], rectangle[field]);
    return null;
  });

  await flow("Share link", async () => {
    const shareButton = page.getByRole("button", { name: /Share/ });
    if (!(await shareButton.count())) return 'Share accessible button is unavailable';
    await shareButton.first().click();
    const copyButton = page.getByRole("button", { name: "Copy", exact: true });
    await copyButton.waitFor({ state: "visible", timeout: 10000 });
    await copyButton.click();
    await page.waitForFunction(() => {
      const text = document.body.innerText;
      const links = [...document.querySelectorAll("a[href]")].map(link => link.href);
      const inputs = [...document.querySelectorAll("input")].map(input => input.value);
      return [...links, ...inputs, text].some(value => /(?:\/r\/|\?r=).*#k=/.test(value));
    }, null, { timeout: 15000 });
    return null;
  });
} catch (error) {
  report("Setup", "FAIL", error?.message || String(error));
} finally {
  await browser?.close().catch(() => {});
}

process.exitCode = results.length === 7 && results.every(result => result.status === "PASS") ? 0 : 1;
