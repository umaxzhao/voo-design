import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    const nodes = [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "a", name: "A" },
      { ...createRectNode({ x: 300, y: 140, width: 80, height: 60 }), id: "b", name: "B" },
      { ...createRectNode({ x: 520, y: 100, width: 80, height: 60 }), id: "c", name: "C" },
    ];
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 800, height: 500, nodes });
    e.selectExactly(["a", "b"]);
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 80, panY: 60 }, pendingArtboardFitId: null });
  });
  // setDoc can recreate the engine; wait for the new instance instead of
  // reading a stale/null test hook.
  await page.waitForFunction(() => Boolean(window.__vooEditor && window.__vooStore?.activeDocumentId), null, { timeout: 15000 });
  await page.waitForTimeout(300);
  const positions = () => page.evaluate(() => Object.fromEntries(["a", "b", "c"].map((id) => { const n = window.__vooEditor.getNode(id); return [id, { x: n.x, y: n.y, width: n.width, height: n.height }]; })));
  const before = await positions();
  const properties = page.getByTestId("editor-properties-panel");
  const distributeH = properties.getByRole("button", { name: "Even horizontal centres", exact: true });
  assert.equal(await distributeH.getAttribute("aria-disabled"), "true", "distribute needs three layers");
  await properties.getByRole("button", { name: "Align left", exact: true }).click();
  await page.waitForTimeout(200);
  const aligned = await positions();
  assert.equal(aligned.a.x, 100); assert.equal(aligned.b.x, 100);
  await page.evaluate(() => window.__vooEditor.undo());
  await page.waitForTimeout(150);
  assert.deepEqual((await positions()).b.x, before.b.x, "one undo restores the move");

  await page.evaluate(() => window.__vooEditor.selectExactly(["a", "b", "c"]));
  await page.waitForTimeout(200);
  assert.equal(await distributeH.getAttribute("aria-disabled"), "false", "distribute enables with three");
  await distributeH.click();
  await page.waitForTimeout(200);
  const spread = await positions();
  const centres = ["a", "b", "c"].map((id) => spread[id].x + spread[id].width / 2).sort((l, r) => l - r);
  assert.ok(Math.abs((centres[1] - centres[0]) - (centres[2] - centres[1])) < 1, `centres evenly spaced: ${centres}`);
  await page.evaluate(() => window.__vooEditor.undo());
  await page.waitForTimeout(150);
  assert.deepEqual(await positions(), before, "one undo restores distribution");
  console.log(JSON.stringify({ passed: ["distribute disabled at 2", "align left", "undo align", "distribute enabled at 3", "even centres", "undo distribute"], centres }));
});
