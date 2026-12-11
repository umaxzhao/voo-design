// Hover stays in sync both ways: a layer row sets the engine's hovered node,
// and engine hover highlights the matching row without re-rendering the tree.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 800, height: 500, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 100, height: 80, fill: "#ff0000" }), id: "hover-a", name: "Hover A" },
      { ...createRectNode({ x: 300, y: 100, width: 100, height: 80, fill: "#00ff00" }), id: "hover-b", name: "Hover B" },
    ] });
    editor.setTool("select");
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 120, panY: 80 }, pendingArtboardFitId: null });
  });
  await page.getByTestId("editor-layers-panel").waitFor();
  await page.locator("#layer-row-hover-a").waitFor();
  // The expensive part is the tree build; the panel component itself may
  // re-render on shell hover state, but the cached tree must not rebuild.
  const rendersBefore = await page.evaluate(() => window.__vooTestLayerTreeBuilds ?? null);
  assert.notEqual(rendersBefore, null, "the test hook counts layer tree builds");

  // Layer row -> canvas hover.
  await page.locator("#layer-row-hover-a").hover();
  await page.waitForFunction(() => window.__vooEditor.getHoveredNodeId?.() === "hover-a", null, { timeout: 5000 });
  await page.mouse.move(10, 10);
  await page.waitForFunction(() => window.__vooEditor.getHoveredNodeId?.() === null, null, { timeout: 5000 });

  // Canvas hover -> layer row highlight.
  await page.evaluate(() => window.__vooEditor.setHoveredNode("hover-b"));
  await page.waitForFunction(() => document.querySelector("#layer-row-hover-b")?.style.boxShadow.includes("inset"), null, { timeout: 5000 });
  assert.equal(await page.locator("#layer-row-hover-a").evaluate((row) => row.style.boxShadow), "");
  await page.evaluate(() => window.__vooEditor.setHoveredNode("hover-a"));
  await page.waitForFunction(() => document.querySelector("#layer-row-hover-a")?.style.boxShadow.includes("inset"), null, { timeout: 5000 });
  assert.equal(await page.locator("#layer-row-hover-b").evaluate((row) => row.style.boxShadow), "");
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true);
  const rendersAfter = await page.evaluate(() => window.__vooTestLayerTreeBuilds ?? null);
  assert.equal(rendersAfter, rendersBefore, `hover must not rebuild the layer tree: ${rendersBefore} -> ${rendersAfter}`);
  console.log(JSON.stringify({ passed: ["row to canvas", "canvas to row", "no tree re-render"], hovered: "hover-a", layerRenders: rendersBefore }));
});
