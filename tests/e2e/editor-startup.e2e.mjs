// The editor must reach an interactive document without a render-order crash.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByTestId("editor-top-bar").waitFor({ timeout: 30000 });
  const ready = await page.evaluate(() => Boolean(window.__vooStore?.activeDocumentId && window.__vooEditor));
  assert.equal(ready, true, "the editor opened a document");
  assert.equal(await page.getByTestId("design-editor").count(), 1);

  // Hold the imported asset so the opening state lasts through a real paint.
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/opening-asset.svg", async route => {
    await pending;
    await route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>' });
  });
  try {
    const requested = page.waitForRequest("**/opening-asset.svg", { timeout: 10000 });
    await page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const { createDocument, createImageNode, createGroupNode } = await import("/src/canvas/editor/scene_model.js");
      const frame = { ...createGroupNode({ x: 0, y: 0, width: 500, height: 400 }),
        name: "Artwork", isFrame: true, frame: true };
      const image = createImageNode({ x: 0, y: 0, width: 400, height: 300, src: location.origin + "/opening-asset.svg" });
      const sceneDoc = { ...createDocument(900, 600), isCanvasRoot: true, nodes: [frame, { ...image, parentId: frame.id }] };
      useDesignStore.getState().loadVooProject({ fileName: "Artwork.fig", vooData: { document: {
        ...sceneDoc, pages: [{ id: "opening-page", label: "Page 1", sceneDoc }],
      } } });
    });
    await requested;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByTestId("editor-page-title").isVisible(), false, "Page 1 appeared as an empty Frame during import");
    assert.equal(await page.evaluate(() => window.__vooEditor.getDocument().isCanvasRoot), true);
  } finally {
    release();
  }
  await page.getByTestId("editor-canvas-frame-label").waitFor();
  assert.deepEqual(await page.getByTestId("editor-canvas-frame-label").allTextContents(), ["Artwork"]);
  assert.equal(await page.evaluate(() => window.__vooEditor.getDocument().nodes.length), 2);
  console.log("editor startup ok");
});
