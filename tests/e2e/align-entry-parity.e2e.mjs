import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 800, height: 500, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "a", name: "A" },
      { ...createRectNode({ x: 300, y: 140, width: 80, height: 60 }), id: "b", name: "B" },
      { ...createRectNode({ x: 520, y: 100, width: 80, height: 60 }), id: "c", name: "C" },
    ] });
    e.selectExactly(["a", "b"]);
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 80, panY: 60 }, pendingArtboardFitId: null });
  });
  await page.waitForTimeout(300);
  const toolbar = page.getByTestId("editor-toolbar");
  const panel = page.getByTestId("editor-properties-panel");
  const positions = () => page.evaluate(() => Object.fromEntries(["a", "b", "c"].map((id) => { const n = window.__vooEditor.getNode(id); return [id, { x: n.x, y: n.y }]; })));
  const original = await positions();
  const run = async (scope, name) => {
    await scope.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(200);
    const result = await positions();
    await page.evaluate(() => window.__vooEditor.undo());
    await page.waitForTimeout(150);
    assert.deepEqual(await positions(), original, `${name} from ${scope === toolbar ? "toolbar" : "panel"} undoes once`);
    return result;
  };
  const toolbarAlign = await run(toolbar, "Align left");
  const panelAlign = await run(panel, "Align left");
  assert.deepEqual(toolbarAlign, panelAlign, "align entries agree");

  await page.evaluate(() => window.__vooEditor.selectExactly(["a", "b", "c"]));
  await page.waitForTimeout(200);
  const toolbarDistribute = await run(toolbar, "Even horizontal centres");
  const panelDistribute = await run(panel, "Even horizontal centres");
  assert.deepEqual(toolbarDistribute, panelDistribute, "distribute entries agree");
  console.log(JSON.stringify({ passed: ["align parity", "distribute parity", "each entry undoes once"], align: toolbarAlign, distribute: toolbarDistribute }));
});
