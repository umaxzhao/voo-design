// Level of detail is only allowed to shorten a camera gesture. While the
// camera moves, sub-pixel layers may be dropped; once it settles, the paint
// must be the exact scene again. The Skia host exposes the element count of
// each built frame under ?voo-test=1, so this checks the scene itself instead
// of comparing mid-gesture screenshots.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const frame = () => page.evaluate(() => window.__vooTestSkiaFrame ?? null);
  const settle = async () => {
    await page.waitForTimeout(500);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const editor = window.__vooEditor;
    const nodes = [];
    for (let i = 0; i < 300; i += 1) {
      nodes.push(createRectNode({ x: (i % 30) * 20, y: Math.floor(i / 30) * 20, width: 12, height: 12,
        fill: i % 3 ? "#3366ff" : "#ff6633" }));
    }
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes });
    editor.setTool("select");
    editor.selectExactly([]);
    // 5% zoom: every 12px layer is 0.6px, i.e. sub-pixel on both axes.
    useDesignStore.setState({ editorCamera: { zoom: 0.05, panX: 320, panY: 210 }, pendingArtboardFitId: null });
  });
  await page.getByTestId("editor-layers-panel").waitFor();
  await settle();
  const rested = await frame();
  assert.equal(rested?.cameraMoving, false, "a still camera paints without the shortcut");
  assert.equal(rested.elements, 300, "every layer is in the settled scene");

  // One camera write, then read the frame it produced.
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().setEditorViewport({ panX: 332 });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const moving = await frame();
  assert.equal(moving?.cameraMoving, true, "the pan frame is a moving frame");
  assert.ok(moving.elements < rested.elements,
    `sub-pixel layers are dropped while moving: ${moving.elements} of ${rested.elements}`);

  // The settle timer repaints the exact scene at the same camera.
  await settle();
  const settled = await frame();
  assert.equal(settled?.cameraMoving, false, "the settle repaint is not a moving frame");
  assert.equal(settled.elements, rested.elements,
    "the settled repaint restores every layer");

  // A zoom gesture follows the same contract.
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().setEditorViewport({ zoom: 0.025 });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const zooming = await frame();
  assert.ok(zooming.cameraMoving && zooming.elements < rested.elements, "zoom also drops sub-pixel layers");
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().setEditorViewport({ zoom: 0.05 });
  });
  await settle();
  assert.equal((await frame()).elements, rested.elements, "the zoom settle repaint restores every layer");
  console.log(JSON.stringify({ passed: ["moving frame reduced", "settle restores the exact scene", "zoom follows the same contract"],
    rested: rested.elements, moving: moving.elements, zooming: zooming.elements }));
});
