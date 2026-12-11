import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { handleDrawingShortcut } = await import("/src/canvas/editor-shortcut-drawing.js");
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 80 + i * 60, y: 80 });
      e.updateNode(node.id, { width: 40, height: 40 });
      ids.push(node.id);
    }
    const context = { engine: e, toolRef: { current: "select" }, targetNodeIdRef: { current: null }, nudgedRef: { current: false } };
    const press = (key) => handleDrawingShortcut(
      { key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} },
      context,
    );
    const alive = () => ids.map((id) => Boolean(e.getNode(id)));
    const run = async (key) => {
      e.selectExactly(ids);
      press(key);
      const after = alive();
      await e.undo();
      const undo = alive();
      await e.redo();
      const redo = alive();
      await e.undo();
      return { after, undo, redo };
    };
    return { backspace: await run("Backspace"), del: await run("Delete") };
  });
  console.log(JSON.stringify(result));
  for (const key of ["backspace", "del"]) {
    assert.deepEqual(result[key].after, [false, false, false], `${key} deletes the whole multi-selection`);
    assert.deepEqual(result[key].undo, [true, true, true], `${key} undo restores every layer`);
    assert.deepEqual(result[key].redo, [false, false, false], `${key} redo deletes them again`);
  }
  assert.deepEqual(result.backspace, result.del, "both keys share one semantic");
});
