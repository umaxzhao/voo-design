import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parseSvgStringToNodes } from "../../src/canvas/editor/editor_svg_import.js";
import { parseGradient } from "../../src/canvas/color_picker/gradient_fill.js";
import { COMMAND_DEFINITIONS } from "../../src/canvas/editor/command_table/definitions.js";

const inventory = { commands: Object.keys(COMMAND_DEFINITIONS) };
async function capture(root, surface) {
  if (!process.env.VOO_UI_INVENTORY) return;
  inventory[surface] = await root.locator('button,input,select,textarea,[role="menuitem"],[role="option"],[role="tab"]').evaluateAll(elements =>
    elements.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").map(e => ({
      role: e.getAttribute("role") || e.tagName.toLowerCase(),
      label: e.getAttribute("aria-label") || e.title || e.innerText?.trim() || e.placeholder || e.dataset.testid || "",
      disabled: e.matches(":disabled,[aria-disabled=true]"),
    })));
  await writeFile(process.env.VOO_UI_INVENTORY, JSON.stringify(inventory, null, 2));
}
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });

async function sampleExport(page, format, shape) {
  await page.getByTestId("titlebar-export").click();
  const dialog = page.getByTestId("design-export-dialog");
  await dialog.getByTestId("file-mode-export").click();
  await dialog.getByRole("radio", { name: "Selected layers" }).click();
  await button(dialog, format === "PNG" ? "PNG (lossless)" : format).click();
  const [download] = await Promise.all([page.waitForEvent("download"), button(dialog, "Export").click()]);
  const bytes = await readFile(await download.path());
  assert.ok(download.suggestedFilename().endsWith(`.${format.toLowerCase()}`));
  if (format === "SVG") {
    assert.match(bytes.toString(), /<linearGradient/);
    const rect = parseSvgStringToNodes(bytes.toString()).nodes.find(node => node.kind === "rect");
    assert.deepEqual(parseGradient(rect.fill).geometry, parseGradient(shape.fill).geometry);
  }
  const mime = format === "SVG" ? "image/svg+xml" : "image/png";
  return page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const pixels = [[0.25, 0.3], [0.5, 0.5], [0.7, 0.25], [0.7, 0.75]].map(([x, y]) =>
      [...ctx.getImageData(x * image.width, y * image.height, 1, 1).data]);
    return { width: image.width, height: image.height, pixels };
  }, `data:${mime};base64,${bytes.toString("base64")}`);
}

const options = { openDocument: false, mcpLink: false, preparePage: page => page.route("**/*", route =>
  new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort()) };
let snapshot;
let savedShape;
await withEditorBrowser(async ({ page }) => {
  page.setDefaultTimeout(15000);
  const bar = page.getByTestId("editor-top-bar");
  const ready = () => page.waitForFunction(() => window.__vooEditor && !window.__vooStore.welcomeOpen &&
    document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.dataset.openGuard === "off");
  await page.locator(".welcome-dashboard").waitFor();
  await capture(page, "welcome");
  const [cancel] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("titlebar-import").click()]);
  await cancel.setFiles([]);
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), false);
  await button(bar, "New File").click();
  await ready();
  const drag = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 10 });
    await page.mouse.up();
  };
  await capture(page, "empty");
  await page.getByTestId("titlebar-export").click();
  const dialog = page.getByTestId("design-export-dialog");
  await dialog.getByTestId("file-mode-export").click();
  await dialog.waitFor();
  await capture(dialog, "export");
  assert.ok(await dialog.getByRole("radio", { name: "Selected layers" }).isDisabled());
  await button(dialog, "Cancel").click();
  await page.keyboard.press("r");
  await drag(480, 320, 240, 140);
  const panel = page.getByTestId("editor-properties-panel");
  const radius = panel.getByLabel("Corner radius", { exact: true });
  await radius.fill("19");
  await radius.press("Enter");
  const node = () => page.evaluate(() => window.__vooEditor.getDocument().nodes[0]);
  assert.equal((await node()).cornerRadius, 19);
  await capture(page, "rectangle");
  await button(panel, "Fill").click();
  await page.getByRole("tab", { name: "Gradient", exact: true }).click();
  await page.keyboard.press("Escape");
  const before = await node();
  await button(page, "Select").click();
  const center = await page.evaluate(() => {
    const editor = window.__vooEditor;
    const shape = editor.getDocument().nodes[0];
    return editor.toScreenPoint(shape.x + shape.width / 2, shape.y + shape.height / 2);
  });
  assert.equal(before.kind, "rect");
  await drag(center.x, center.y, 52, 28);
  const edited = await node();
  assert.equal(edited.x, before.x);
  assert.match(edited.fill, /voo-gradient-line/);
  await button(page, "Undo").click();
  assert.equal((await node()).fill, before.fill);
  await button(page, "Redo").click();
  assert.equal((await node()).fill, edited.fill);
  const png = await sampleExport(page, "PNG");
  const svg = await sampleExport(page, "SVG", edited);
  assert.deepEqual([svg.width, svg.height], [png.width, png.height]);
  console.log("Decoded selection", { png: png.pixels, svg: svg.pixels });
  assert.ok(png.pixels.some(pixel => pixel[0] !== png.pixels[0][0]));
  for (const [i, value] of png.pixels.flat().entries()) {
    assert.ok(Math.abs(value - svg.pixels.flat()[i]) <= 3, `channel ${i}: PNG ${value}, SVG ${svg.pixels.flat()[i]}`);
  }
  await dialog.waitFor({ state: "hidden" });
  await button(panel, "Add effect").scrollIntoViewIfNeeded();
  await button(panel, "Add effect").click();
  const picker = page.getByTestId("editor-adjustment-picker");
  await picker.waitFor();
  await button(picker, "Drop shadow").waitFor();
  await capture(picker, "effects");
  await picker.getByTestId("adjustment-picker-search").fill("Drop shadow");
  await button(picker, "Drop shadow").click();
  savedShape = await node();
  assert.ok(savedShape.effects.shadow);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
  await palette.waitFor();
  await capture(palette, "palette");
  await palette.getByRole("combobox").fill("portable .zip snapshot");
  const [download] = await Promise.all([page.waitForEvent("download"),
    palette.getByRole("option").filter({ hasText: /portable \.zip snapshot/i }).click()]);
  snapshot = await readFile(await download.path());
  assert.equal(snapshot.subarray(0, 2).toString(), "PK");
  const name = await page.evaluate(() => window.__vooStore.fileName);
  // Edits live in memory until a Save lands, and this headless fixture has no
  // file handle to save through. Persist the edited document into the
  // workspace explicitly, then verify the reload reads the same shape back.
  const persisted = await page.evaluate(async name => {
    const { buildVooFile } = await import("/src/canvas/store/project_io.js");
    const { encodeVooBinary, decodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { workspaceStorage } = await import("/src/services/workspace_storage.js");
    const file = await buildVooFile({ document: window.__vooEditor.serialise(), kind: "design", version: 2 });
    await workspaceStorage.writeFileBytes(name, encodeVooBinary(file));
    return decodeVooBinary(await workspaceStorage.readFileBytes(name)).document.nodes[0];
  }, name);
  assert.equal(persisted.fill, savedShape.fill);
  assert.equal(persisted.cornerRadius, 19);
  assert.ok(persisted.effects?.shadow?.enabled);
  console.log("Workspace bytes decoded", name);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".welcome-dashboard").waitFor();
  await button(page, name).waitFor();
  if (await page.locator("#crash-recovery-title").isVisible()) await page.keyboard.press("Escape");
  await button(page, name).click();
  await ready();
  assert.equal((await node()).fill, savedShape.fill);
  assert.equal((await node()).cornerRadius, 19);
  assert.ok((await node()).effects.shadow.enabled);
}, options);

// A fresh browser and origin cannot recover state from the first tab or its IndexedDB.
await withEditorBrowser(async ({ page }) => {
  page.setDefaultTimeout(20000);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("titlebar-import").click()]);
  await chooser.setFiles({ name: "gradient.zip", mimeType: "application/zip", buffer: snapshot });
  await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.length === 1 &&
    document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.dataset.openGuard === "off");
  const reopened = await page.evaluate(() => window.__vooEditor.getDocument().nodes[0]);
  // The loader materializes the default shadow spread on first open.
  assert.deepEqual(reopened.effects.shadow, { spread: 0, ...savedShape.effects.shadow });
  for (const key of ["kind", "width", "height", "cornerRadius", "fill", "fills"]) {
    assert.deepEqual(reopened[key], savedShape[key], `cold ZIP import changed ${key}`);
  }
  console.log("Cold ZIP import", snapshot.length, reopened.fill);
  await button(page, "Rectangle 1").click({ button: "right" });
  await page.getByRole("menuitem").first().waitFor();
  await capture(page.getByRole("menu"), "layerMenu");
  await page.getByRole("menuitem", { name: /duplicate/i }).click();
  await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.length === 2);
  await button(page, "Undo").click();
  await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.length === 1);
  await page.mouse.click(850, 580);
  await page.mouse.click(850, 580, { button: "right" });
  const selectAll = page.getByRole("menuitem", { name: /select all/i });
  await selectAll.waitFor();
  await capture(page.getByRole("menu").filter({ has: selectAll }), "canvasMenu");
  await selectAll.click();
  assert.deepEqual(await page.evaluate(() => window.__vooEditor.getSelectedIds()), [reopened.id]);
  await button(page, "Settings").click();
  const settings = page.getByTestId("settings-drawer");
  await settings.waitFor();
  await capture(settings, "settings");
  const rulers = page.getByTestId("editor-ruler-top");
  assert.equal(await rulers.isVisible(), false);
  await settings.getByTestId("settings-show-rulers").click();
  await rulers.waitFor();
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".app-title-mobile-more > button").click();
  await capture(page, "narrow");
  await page.getByTestId("titlebar-export-menu-item").click();
  const dialog = page.getByTestId("design-export-dialog");
  await dialog.getByTestId("file-mode-export").click();
  await dialog.waitFor();
  await button(dialog, "Cancel").click();
  await dialog.waitFor({ state: "hidden" });
  console.log("PASS gradient editing, exports, persistence, context menu and narrow export");
}, options);
