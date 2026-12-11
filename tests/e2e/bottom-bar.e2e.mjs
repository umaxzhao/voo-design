import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByTestId("editor-zoom-percent").waitFor();
  const percent = page.getByTestId("editor-zoom-percent");
  const initial = await percent.innerText();
  assert.match(initial, /^\d+%$/);
  assert.equal(await percent.getAttribute("aria-live"), null, "the live region belongs to the label, not the button");
  // 1d3d9ce0d deduped the announcements into the label span: the button stays
  // the click target, the span is the polite, atomic live region.
  assert.equal(await percent.locator("span").getAttribute("aria-live"), "polite");
  assert.equal(await percent.locator("span").getAttribute("aria-atomic"), "true");
  const zoom = () => page.evaluate(() => window.__vooEditor.getViewport().zoom);
  const before = await zoom();
  const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
  await zoomIn.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  const after = await zoom();
  assert.ok(after > before, `keyboard zoom in: ${before} -> ${after}`);
  assert.notEqual(await percent.innerText(), initial);
  await percent.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  assert.equal(await percent.innerText(), "100%");
  const board = await page.evaluate(() => document.querySelector("[data-editor-artboard]").getBoundingClientRect().toJSON());
  const expected = await page.evaluate(({ x, y }) => { const point = window.__vooEditor.toDocPoint(x, y); return `${Math.round(point.x)}, ${Math.round(point.y)}`; }, { x: board.x + board.width / 2, y: board.y + board.height / 2 });
  await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2);
  await page.waitForTimeout(120);
  assert.equal(await page.getByTestId("editor-cursor-position").innerText(), expected, "cursor readout matches document coordinates");

  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), nodes: [{ ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "status-node", name: "Status node" }, { ...createRectNode({ x: 260, y: 100, width: 80, height: 60 }), id: "other-node", name: "Other node" }] });
    e.selectExactly(["status-node"]);
  });
  await page.waitForTimeout(200);
  assert.match(await page.getByTestId("editor-selection-status").innerText(), /Status node/);
  await page.evaluate(() => window.__vooEditor.selectExactly([]));
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("editor-selection-status").innerText(), "No selection");
  await page.evaluate(() => window.__vooEditor.selectExactly(["status-node", "other-node"]));
  await page.waitForTimeout(200);
  assert.match(await page.getByTestId("editor-selection-status").innerText(), /2 selected/);

  // A real document edit, not a store poke, must flip the dirty indicator.
  await page.evaluate(() => window.__vooEditor.moveNodeBy("status-node", 10, 0, { commit: true }));
  await page.waitForFunction(() => document.querySelector('[data-testid="editor-save-status"]')?.textContent === "Unsaved", null, { timeout: 5000 });
  assert.equal(await page.getByTestId("editor-save-status").getAttribute("aria-live"), "polite");
  // Drive the real save path: a fake File System Access handle captures the
  // written bytes, and the save action clears the dirty flag.
  await page.evaluate(() => {
    window.__savedBytes = 0;
    window.showSaveFilePicker = async () => ({
      name: "bottom-bar-probe.voo",
      createWritable: async () => ({
        write: async (bytes) => { window.__savedBytes = bytes?.length ?? bytes?.byteLength ?? 0; },
        close: async () => {},
      }),
    });
    window.dispatchEvent(new CustomEvent("voo:file-save"));
  });
  await page.waitForFunction(() => document.querySelector('[data-testid="editor-save-status"]')?.textContent === "Saved", null, { timeout: 15000 });
  assert.ok(await page.evaluate(() => window.__savedBytes) > 0, "save wrote bytes");
  await page.waitForTimeout(1000);
  assert.equal(await page.getByTestId("editor-save-status").innerText(), "Saved", "Saved state persists");

  console.log(JSON.stringify({ passed: ["zoom percent text", "aria-live", "keyboard zoom", "keyboard reset", "cursor coordinates", "selection status", "multi-selection", "real dirty indicator", "real save clears it"], initial, zoom: [before, after], cursor: expected }));
});
