import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByTestId("editor-zoom-percent").waitFor();
  assert.equal(await page.getByTestId("editor-status-bar").count(), 0, "cursor and status readouts are hidden from the canvas corner");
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
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), nodes: [{ ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "status-node", name: "Status node" }, { ...createRectNode({ x: 260, y: 100, width: 80, height: 60 }), id: "other-node", name: "Other node" }] });
    e.selectExactly(["status-node"]);
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__vooEditor.selectExactly([]));
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__vooEditor.selectExactly(["status-node", "other-node"]));
  await page.waitForTimeout(200);

  // A real document edit followed by file-save must still produce bytes.
  await page.evaluate(() => window.__vooEditor.moveNodeBy("status-node", 10, 0, { commit: true }));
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
  await page.waitForFunction(() => (window.__savedBytes ?? 0) > 0, null, { timeout: 15000 });
  assert.ok(await page.evaluate(() => window.__savedBytes) > 0, "save wrote bytes");

  console.log(JSON.stringify({ passed: ["hidden canvas corner status", "zoom percent text", "aria-live", "keyboard zoom", "keyboard reset", "real file save"], initial, zoom: [before, after] }));
});
