import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const selection = await page.evaluate(async () => {
    const { createRectNode, createGroupNode } = await import("/src/canvas/editor/scene_model.js");
    const editor = window.__vooEditor;
    const frame = { ...createGroupNode({ x: 10, y: 10, width: 300, height: 250 }), id: "export-frame", isFrame: true };
    const shape = { ...createRectNode({ x: 25, y: 25, width: 80, height: 60, fill: "#ff0000" }), name: "Export rectangle", parentId: frame.id, exportPresets: [{ id: "old", type: "image/png", scale: 1 }] };
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, nodes: [frame, shape] });
    editor.selectExactly([shape.id]);
    editor.setTool("select");
    editor.commitEditorDocument();
    return shape.id;
  });
  const inspector = page.getByTestId("editor-properties-panel");
  await inspector.getByRole("button", { name: "Export rectangle", exact: true }).waitFor({ timeout: 6000 });
  const format = inspector.getByRole("button", { name: /^Format: (PNG|SVG)$/ });
  assert.equal(await format.getAttribute("aria-label"), "Format: PNG");
  const rasterReady = page.waitForEvent("download", { timeout: 10000 });
  await inspector.getByRole("button", { name: "Export", exact: true }).click();
  const raster = await rasterReady;
  const png = await readFile(await raster.path());
  assert.equal(raster.suggestedFilename(), "Export rectangle@1x.png");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [80, 60]);

  await format.click();
  let options = page.getByRole("listbox", { name: "Format" });
  await options.waitFor();
  assert.equal(await options.getByRole("option", { name: "SVG", exact: true }).count(), 1,
    "The inspector format list must include SVG");
  await options.getByRole("option", { name: "SVG", exact: true }).click();
  await inspector.getByRole("button", { name: "Format: SVG", exact: true }).waitFor();
  await inspector.getByRole("button", { name: /^Export scale\b/ }).waitFor({ state: "hidden", timeout: 5000 });
  assert.equal(await inspector.getByRole("button", { name: /^Quality\b/ }).count(), 0);
  await inspector.getByRole("textbox", { name: "Suffix", exact: true }).fill("vector");
  await page.waitForFunction((id) => window.__vooEditor.getNode(id).exportPresets[0].suffix === "vector", selection);
  const vectorReady = page.waitForEvent("download", { timeout: 10000 });
  await inspector.getByRole("button", { name: "Export", exact: true }).click();
  const vector = await vectorReady;
  const svg = await readFile(await vector.path(), "utf8");
  assert.equal(vector.suggestedFilename(), "Export rectangle-vector.svg");
  assert.match(svg, /<svg\b/);
  assert.match(svg, /<rect\b[^>]*fill="#ff0000"/);
  const stored = await page.evaluate((id) => window.__vooEditor.getNode(id).exportPresets, selection);
  assert.equal(stored[0].type, "image/svg+xml");

  await format.click();
  options = page.getByRole("listbox", { name: "Format" });
  await options.getByRole("option", { name: "More formats…", exact: true }).click();
  const dialog = page.getByTestId("design-export-dialog");
  await dialog.waitFor();
  assert.equal(await dialog.getByRole("button", { name: "SVG", exact: true }).getAttribute("aria-pressed"), "true");
  assert.equal(await dialog.getByRole("radio", { name: "Selected layers", exact: true }).getAttribute("aria-checked"), "true");
  assert.equal(await dialog.getByRole("button", { name: "HTML project (ZIP)", exact: true }).count(), 1);
  assert.equal(await dialog.getByRole("button", { name: "WebM", exact: true }).count(), 1);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.deepEqual(await page.evaluate((id) => window.__vooEditor.getNode(id).exportPresets, selection), stored);
  console.log("PASS inspector selection SVG contains a vector rectangle; More formats opens the full selection export without modifying the preset");
});
