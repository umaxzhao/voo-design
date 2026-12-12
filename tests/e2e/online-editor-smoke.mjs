// Post-deploy acceptance against the live editor. Every check gets a fresh
// browser context and its own hardcoded document, so one flow cannot leak
// state into another. On failure the output names the live revision and the
// captured page errors. Set VOO_SMOKE_URL to run it.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { serializeFigArchive } from "../../src/canvas/figma/fig-file.js";
import { loadFigmaSchema } from "../../src/canvas/figma/figma-schema.js";
import { runAltGroupCopyScenario, setSharedCamera } from "./editor-camera-driver.mjs";

const url = process.env.VOO_SMOKE_URL;
if (!url) {
  console.log("online-editor-smoke: skipped (set VOO_SMOKE_URL)");
  process.exit(0);
}

const DRAG_CAMERA = { zoom: 1, panX: 220, panY: 200 };
const browser = await chromium.launch({ headless: true });
const results = [];

const readRevision = async () => {
  const response = await fetch(url);
  const html = await response.text();
  return html.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0] ?? "unknown";
};
const revision = await readRevision();

const openEditor = async (page) => {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 90000 });
  // The welcome-screen action is labelled "New File" (titlebar-export); its
  // visible label is "New", so the accessible name is the aria-label.
  await page.getByTestId("titlebar-export").click();
  await page.waitForFunction(() => window.__vooEditor, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
};

const LOCAL_ENGINE_URL = /^http:\/\/(127\.0\.0\.1|localhost):1234\//;

const check = async (name, run, contextOptions = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...contextOptions });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    // The editor probes the optional local model engine. On a server
    // deployment nothing listens on 127.0.0.1:1234 and the refused request is
    // expected; every other console error still fails the check.
    const source = message.location()?.url ?? "";
    if (LOCAL_ENGINE_URL.test(source) && /ERR_CONNECTION_REFUSED/.test(message.text())) return;
    errors.push(message.text());
  });
  const started = Date.now();
  try {
    const detail = await run(page);
    assert.equal(errors.length, 0, `page errors: ${errors.slice(0, 3).join(" | ")}`);
    results.push({ name, status: "PASS", ms: Date.now() - started, detail });
    console.log(`PASS ${name} ${Date.now() - started}ms ${detail ? JSON.stringify(detail).slice(0, 300) : ""}`);
  } catch (error) {
    results.push({ name, status: "FAIL", ms: Date.now() - started, error: error.message, errors: errors.slice(0, 5) });
    console.log(`FAIL ${name} revision=${revision} ${Date.now() - started}ms`);
    console.log(`  ${error.stack?.split("\n").slice(0, 6).join("\n  ") ?? error.message}`);
    if (errors.length) console.log(`  page errors: ${errors.slice(0, 5).join(" | ")}`);
  } finally {
    await context.close();
  }
};

const cameraOfLayer = (page) => page.evaluate(() => {
  const layer = document.querySelector('[data-testid="editor-artboards-layer"]');
  const matrix = new DOMMatrixReadOnly(getComputedStyle(layer).transform);
  return { panX: matrix.m41, panY: matrix.m42 };
});
const keydown = async (context, page) => {
  const client = await context.newCDPSession(page);
  await client.send("Runtime.enable");
  const { result } = await client.send("Runtime.evaluate", { expression: "window" });
  const { listeners } = await client.send("DOMDebugger.getEventListeners", { objectId: result.objectId, depth: 0, pierce: true });
  const rows = listeners.filter((listener) => listener.type === "keydown");
  return { total: rows.length, capture: rows.filter((listener) => listener.useCapture).length };
};
const screenOf = (page, id, dx = 0, dy = 0) => page.evaluate(({ id, dx, dy }) => {
  const editor = window.__vooEditor, node = editor.getNode(id), viewport = editor.getViewport();
  const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
  return {
    x: board.left + (node.x + dx) * viewport.zoom + (viewport.panX || 0),
    y: board.top + (node.y + dy) * viewport.zoom + (viewport.panY || 0),
  };
}, { id, dx, dy });

await check("frame-navigation", async (page) => {
  await openEditor(page);
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, nodes: [
      { id: "current-frame", kind: "group", isFrame: true, frame: true, visible: true, x: 80, y: 70, width: 300, height: 200, fill: "#222222" },
      { id: "frame-child", kind: "rect", parentId: "current-frame", visible: true, x: 110, y: 100, width: 60, height: 40, fill: "#ff0000" },
    ] });
    editor.setTool("select"); editor.selectExactly(["current-frame"]);
  });
  await setSharedCamera(page, DRAG_CAMERA);
  const childPoint = await screenOf(page, "frame-child", 30, 20);
  await page.mouse.click(childPoint.x, childPoint.y);
  assert.deepEqual(await page.evaluate(() => window.__vooEditor.getSelectedIds()), ["frame-child"], "visible child wins");
  const framePoint = await screenOf(page, "current-frame", 280, 180);
  await page.mouse.click(framePoint.x, framePoint.y);
  assert.deepEqual(await page.evaluate(() => window.__vooEditor.getSelectedIds()), ["current-frame"], "frame surface wins when empty");
  const beforeSpace = await cameraOfLayer(page);
  const empty = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    return { x: stage.left + stage.width * 0.55, y: stage.top + stage.height * 0.8 };
  });
  await page.keyboard.down("Space");
  await page.mouse.move(empty.x, empty.y); await page.mouse.down();
  await page.mouse.move(empty.x + 40, empty.y + 30, { steps: 6 }); await page.mouse.up();
  await page.keyboard.up("Space");
  const afterSpace = await cameraOfLayer(page);
  assert.equal(afterSpace.panX, beforeSpace.panX + 40);
  assert.equal(afterSpace.panY, beforeSpace.panY + 30);
  const beforeMiddle = await cameraOfLayer(page);
  await page.mouse.move(empty.x, empty.y); await page.mouse.down({ button: "middle" });
  await page.mouse.move(empty.x - 35, empty.y - 25, { steps: 6 }); await page.mouse.up({ button: "middle" });
  const afterMiddle = await cameraOfLayer(page);
  assert.equal(afterMiddle.panX, beforeMiddle.panX - 35);
  assert.equal(afterMiddle.panY, beforeMiddle.panY - 25);
  await page.evaluate(() => window.__vooEditor.selectExactly(["frame-child"]));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true, "undo keeps the editor");
  const open = await keydown(page.context(), page);
  await page.keyboard.press("Tab"); await page.waitForTimeout(250);
  const hidden = await keydown(page.context(), page);
  await page.keyboard.press("Tab"); await page.waitForTimeout(250);
  const shown = await keydown(page.context(), page);
  assert.ok(hidden.capture <= open.capture && shown.capture <= open.capture, `listeners accumulate: ${JSON.stringify({ open, hidden, shown })}`);
  return { open, hidden, shown };
});

await check("multi-reparent", async (page) => {
  await openEditor(page);
  const moved = await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 900, height: 600, nodes: [
      { id: "target", kind: "group", isFrame: true, frame: true, visible: true, x: 300, y: 40, width: 400, height: 300, fill: "#eeeeee" },
      { id: "first", kind: "rect", visible: true, x: 60, y: 60, width: 80, height: 60, fill: "#ff0000" },
      { id: "second", kind: "rect", visible: true, x: 180, y: 60, width: 80, height: 60, fill: "#00ff00" },
    ] });
    editor.moveIntoGroup(["first", "second"], "target");
    return ["first", "second"].map((id) => editor.getNode(id)?.parentId ?? null);
  });
  assert.deepEqual(moved, ["target", "target"]);
  await page.evaluate(() => window.__vooEditor.undo());
  const restored = await page.evaluate(() => ["first", "second"].map((id) => window.__vooEditor.getNode(id)?.parentId ?? null));
  assert.deepEqual(restored, [null, null]);
  return { moved, restored };
});

await check("four-corner-handles", async (page) => {
  await openEditor(page);
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 1000, height: 700, nodes: [
      { id: "corner-target", kind: "rect", visible: true, x: 300, y: 220, width: 160, height: 120, fill: "#ff0000" },
    ] });
    editor.setTool("select"); editor.selectExactly(["corner-target"]);
  });
  await setSharedCamera(page, DRAG_CAMERA);
  const base = { x: 300, y: 220, width: 160, height: 120 };
  const reset = async () => {
    await page.evaluate((base) => { const editor = window.__vooEditor; editor.updateNode("corner-target", base); editor.selectExactly(["corner-target"]); }, base);
    await page.waitForTimeout(150);
  };
  const drag = async (point, delta) => {
    await page.mouse.move(point.x, point.y); await page.mouse.down();
    await page.mouse.move(point.x + delta.x, point.y + delta.y, { steps: 10 }); await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const read = () => page.evaluate(() => { const node = window.__vooEditor.getNode("corner-target"); return { x: node.x, y: node.y, width: node.width, height: node.height }; });
  const results = {};
  await reset(); await drag(await screenOf(page, "corner-target", base.width + 3, base.height + 3), { x: 12, y: 10 }); results.se = await read();
  await reset(); await drag(await screenOf(page, "corner-target", -3, -3), { x: -12, y: -10 }); results.nw = await read();
  await reset(); await drag(await screenOf(page, "corner-target", base.width + 3, -3), { x: 12, y: -10 }); results.ne = await read();
  await reset(); await drag(await screenOf(page, "corner-target", -3, base.height + 3), { x: -12, y: 10 }); results.sw = await read();
  for (const [corner, box] of Object.entries(results)) {
    assert.ok(box.width > base.width && box.height > base.height, `${corner} resizes: ${JSON.stringify(box)}`);
  }
  assert.equal(results.se.x, base.x); assert.equal(results.se.y, base.y);
  assert.ok(results.nw.x < base.x && results.nw.y < base.y);
  assert.equal(results.ne.x, base.x); assert.ok(results.ne.y < base.y);
  assert.ok(results.sw.x < base.x); assert.equal(results.sw.y, base.y);
  return results;
});

await check("touch-two-finger-pan", async (page) => {
  await openEditor(page);
  await setSharedCamera(page, DRAG_CAMERA);
  const client = await page.context().newCDPSession(page);
  const centre = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    return { x: stage.left + stage.width / 2, y: stage.top + stage.height / 2 };
  });
  const touch = (type, points) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, index) => ({ x: point.x, y: point.y, id: index + 1 })),
  });
  const before = await cameraOfLayer(page);
  await touch("touchStart", [{ x: centre.x - 50, y: centre.y }, { x: centre.x + 50, y: centre.y }]);
  for (let step = 1; step <= 5; step += 1) {
    await touch("touchMove", [
      { x: centre.x - 50 + step * 8, y: centre.y + step * 6 },
      { x: centre.x + 50 + step * 8, y: centre.y + step * 6 },
    ]);
  }
  // Read before touchEnd: releasing the fingers starts pan inertia, which
  // keeps moving the camera past the finger delta.
  await page.waitForTimeout(120);
  const after = await cameraOfLayer(page);
  await touch("touchEnd", []);
  await page.waitForTimeout(200);
  assert.ok(Math.abs(after.panX - before.panX - 40) < 4, `touch pan X: ${JSON.stringify({ before, after })}`);
  assert.ok(Math.abs(after.panY - before.panY - 30) < 4, `touch pan Y: ${JSON.stringify({ before, after })}`);
  return { before, after };
}, { hasTouch: true });

await check("handle-36px-boundary", async (page) => {
  await openEditor(page);
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 1000, height: 700, nodes: [
      { id: "boundary", kind: "rect", visible: true, x: 300, y: 300, width: 36, height: 36, fill: "#ff0000" },
    ] });
    editor.setTool("select"); editor.selectExactly(["boundary"]);
  });
  await setSharedCamera(page, DRAG_CAMERA);
  const dragCorner = async () => {
    const corner = await screenOf(page, "boundary", 39, 39);
    await page.mouse.move(corner.x, corner.y); await page.mouse.down();
    await page.mouse.move(corner.x + 12, corner.y + 12, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(150);
  };
  await dragCorner();
  const at36 = await page.evaluate(() => window.__vooEditor.getNode("boundary").width);
  assert.ok(at36 > 36, `36px keeps handles: ${at36}`);
  await page.evaluate(() => { const editor = window.__vooEditor; editor.updateNode("boundary", { width: 35, height: 35, x: 300, y: 300 }); editor.selectExactly(["boundary"]); });
  await page.waitForTimeout(150);
  const corner = await screenOf(page, "boundary", 38, 38);
  await page.mouse.move(corner.x, corner.y); await page.mouse.down();
  await page.mouse.move(corner.x + 12, corner.y + 12, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(150);
  const at35 = await page.evaluate(() => window.__vooEditor.getNode("boundary").width);
  assert.equal(at35, 35, `below 36px hides handles: ${at35}`);
  await page.evaluate(() => { const editor = window.__vooEditor; editor.updateNode("boundary", { width: 35.9, height: 35.9, x: 300, y: 300 }); editor.selectExactly(["boundary"]); });
  await page.waitForTimeout(150);
  const edge = await screenOf(page, "boundary", 38.9, 38.9);
  await page.mouse.move(edge.x, edge.y); await page.mouse.down();
  await page.mouse.move(edge.x + 12, edge.y + 12, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(150);
  const at359 = await page.evaluate(() => window.__vooEditor.getNode("boundary").width);
  assert.ok(Math.abs(at359 - 35.9) < 0.001, `35.9px hides handles: ${at359}`);
  return { at36, at35, at359 };
});

await check("accessibility", async (page) => {
  await openEditor(page);
  const button = page.getByTestId("editor-select-tool");
  await button.hover();
  await page.waitForTimeout(500);
  const tooltip = await page.evaluate(() => {
    const trigger = document.querySelector('[data-testid="editor-select-tool"]');
    const described = trigger?.closest("[aria-describedby]")?.getAttribute("aria-describedby") ?? null;
    const tip = described ? document.getElementById(described) : document.querySelector('[role="tooltip"]');
    return { described, role: tip?.getAttribute("role") ?? null, text: tip?.innerText.trim() ?? "", visible: Boolean(tip?.getClientRects().length) };
  });
  assert.equal(tooltip.role, "tooltip");
  assert.ok(tooltip.visible, `tooltip is visible: ${JSON.stringify(tooltip)}`);
  assert.match(tooltip.text, /Select/);
  assert.ok(tooltip.described, "trigger is described by the tooltip");
  const client = await page.context().newCDPSession(page);
  await client.send("Accessibility.enable");
  const { nodes } = await client.send("Accessibility.getFullAXTree");
  const prop = (node, name) => node.properties?.find((item) => item.name === name)?.value?.value;
  const focusable = nodes.filter((node) => !node.ignored && prop(node, "focusable"));
  // Landmarks such as <main tabindex="-1"> are programmatically focusable
  // but are not controls and do not need an accessible name.
  const landmark = new Set(["main", "banner", "complementary", "contentinfo", "form", "navigation", "region", "search"]);
  const unnamed = focusable.filter((node) => !landmark.has(node.role?.value) && !String(node.name?.value ?? "").trim());
  assert.equal(unnamed.length, 0, `unnamed focusable nodes: ${JSON.stringify(unnamed.slice(0, 5).map((node) => node.role?.value))}`);
  const input = page.locator('input, textarea, [contenteditable="true"]').first();
  await input.focus();
  const before = await page.evaluate(() => window.__vooEditor.getTool());
  await page.keyboard.press("r");
  const inInput = await page.evaluate(() => window.__vooEditor.getTool());
  assert.equal(inInput, before, "single-key shortcuts stay out of form fields");
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("r");
  const onCanvas = await page.evaluate(() => window.__vooEditor.getTool());
  assert.equal(onCanvas, "rect", `canvas shortcut selects the rect tool: ${onCanvas}`);
  return { tooltip: { role: tooltip.role, text: tooltip.text, visible: tooltip.visible, described: Boolean(tooltip.described) }, focusable: focusable.length, unnamed: unnamed.length, shortcut: { before, inInput, onCanvas } };
});

await check("shortcuts-island", async (page) => {
  await openEditor(page);
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, nodes: [
      { id: "toggle-target", kind: "rect", visible: true, x: 100, y: 100, width: 120, height: 90, fill: "#ff0000" },
    ] });
  });
  for (let round = 0; round < 5; round += 1) {
    await page.evaluate(() => window.__vooEditor.selectExactly([]));
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true, `deselect ${round}`);
    await page.evaluate(() => window.__vooEditor.selectExactly(["toggle-target"]));
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true, `select ${round}`);
  }
  return { rounds: 5 };
});

await check("figma-import", async (page) => {
  const guid = (id) => ({ sessionID: 0, localID: id });
  const record = (id, type, parent, fields = {}) => ({ guid: guid(id), type, name: `Smoke ${id}`,
    ...(parent === null ? {} : { parentIndex: { guid: guid(parent), position: String.fromCharCode(33 + id) } }),
    visible: true, opacity: 1, size: { x: 40, y: 40 }, ...fields,
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0, ...fields.transform } });
  const bytes = await serializeFigArchive({ version: 106, schema: await loadFigmaSchema(), message: { nodeChanges: [
    record(0, "DOCUMENT", null), record(1, "CANVAS", 0),
    record(2, "FRAME", 1, { name: "Online Smoke Frame", size: { x: 200, y: 100 }, frameMaskDisabled: true }),
    record(3, "RECTANGLE", 2, { transform: { m02: 20, m12: 20 }, fillPaints: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }] }),
  ] } }, { name: "Online smoke", images: new Map() });
  const dir = await mkdtemp(join(tmpdir(), "voo-smoke-"));
  const file = join(dir, "online-smoke.fig");
  await writeFile(file, Buffer.from(bytes));
  try {
    await openEditor(page);
    await page.evaluate(() => { window.showOpenFilePicker = undefined; });
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser", { timeout: 30000 }),
      page.getByTestId("editor-top-bar").getByRole("button", { name: /^Import project file/ }).click(),
    ]);
    await chooser.setFiles(file);
    await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.some((node) => node.name === "Online Smoke Frame"), null, { timeout: 60000 });
    return { imported: "Online Smoke Frame" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

await check("community-catalog", async (page) => {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 90000 });
  await page.getByRole("button", { name: "Community", exact: true }).first().click({ timeout: 60000 });
  await page.getByTestId("community-tab-styles").click({ timeout: 60000 });
  await page.getByTestId("community-styles-gallery").waitFor({ timeout: 90000 });
  let clicks = 0;
  while (await page.getByTestId("community-styles-load-more").count()) {
    await page.getByTestId("community-styles-load-more").click();
    clicks += 1;
    await page.waitForTimeout(60);
    if (clicks > 40) throw new Error("load more did not finish");
  }
  const counts = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('button[data-testid^="community-style-card-"]')];
    const brands = cards.filter((card) => card.dataset.testid.startsWith("community-style-card-brand-"));
    const images = brands.map((card) => card.querySelector("img")).filter(Boolean);
    const countText = document.querySelector('[data-testid="community-styles-count"]')?.textContent ?? "";
    const [shown, total] = countText.split("/").map((part) => Number(part.trim()));
    return { totalCards: cards.length, brandCards: brands.length, brandImages: images.length,
      brandWithSrc: images.filter((img) => (img.getAttribute("src") ?? "").trim()).length, shown, total };
  });
  // The catalog is content, not a fixture: the gallery must render every entry
  // it reports, and every brand card must render a cover, without pinning the
  // catalog size or the current thumbnail format.
  assert.ok(Number.isFinite(counts.total) && counts.total > 0, `catalog reports entries: ${JSON.stringify(counts)}`);
  assert.equal(counts.totalCards, counts.total, `all catalog entries render: ${JSON.stringify(counts)}`);
  assert.equal(counts.shown, counts.total, `gallery count is fully loaded: ${JSON.stringify(counts)}`);
  assert.ok(counts.brandCards > 0, `brand cards render: ${JSON.stringify(counts)}`);
  assert.equal(counts.brandImages, counts.brandCards, `every brand card has a cover image: ${JSON.stringify(counts)}`);
  assert.equal(counts.brandWithSrc, counts.brandCards, `every brand cover has a source: ${JSON.stringify(counts)}`);
  return { clicks, ...counts };
});

await check("alt-group", async (page) => {
  await openEditor(page);
  return runAltGroupCopyScenario(page);
});

await browser.close();
const failed = results.filter((result) => result.status === "FAIL");
console.log(`\nonline-editor-smoke revision=${revision} passed=${results.length - failed.length} failed=${failed.length}`);
for (const result of results) console.log(`${result.status}\t${result.name}\t${result.ms}ms`);
if (failed.length) {
  console.log(JSON.stringify({ revision, failed }, null, 2));
  process.exit(1);
}
