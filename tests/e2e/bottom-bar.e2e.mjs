import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByTestId("editor-zoom-percent").waitFor();
  const percent = page.getByTestId("editor-zoom-percent");
  const initial = await percent.innerText();
  assert.match(initial, /^\d+%$/);
  assert.equal(await percent.getAttribute("aria-live"), "polite");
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
    e.setDoc({ ...e.getDocument(), nodes: [{ ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "status-node", name: "Status node" }] });
    e.selectExactly(["status-node"]);
  });
  await page.waitForTimeout(200);
  assert.match(await page.getByTestId("editor-selection-status").innerText(), /Status node/);
  await page.evaluate(() => window.__vooEditor.selectExactly([]));
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("editor-selection-status").innerText(), "No selection");

  await page.evaluate(async () => { const { useDesignStore } = await import("/src/store/design_store.js"); useDesignStore.setState({ isDirty: true }); });
  await page.waitForTimeout(150);
  assert.equal(await page.getByTestId("editor-save-status").innerText(), "Unsaved");
  await page.evaluate(async () => { const { useDesignStore } = await import("/src/store/design_store.js"); useDesignStore.setState({ isDirty: false }); });
  await page.waitForTimeout(150);
  assert.equal(await page.getByTestId("editor-save-status").innerText(), "Saved");

  console.log(JSON.stringify({ passed: ["zoom percent text", "aria-live", "keyboard zoom", "keyboard reset", "cursor coordinates", "selection status", "save status"], initial, zoom: [before, after], cursor: expected }));
});
