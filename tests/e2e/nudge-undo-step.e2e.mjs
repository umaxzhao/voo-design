import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { handleDrawingShortcut } = await import("/src/canvas/editor-shortcut-drawing.js");
    const { finishNudge } = await import("/src/canvas/editor-shortcut-nudge.js");
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 100 + i * 60, y: 100 });
      e.updateNode(node.id, { width: 40, height: 40 });
      ids.push(node.id);
    }
    e.selectExactly(ids);
    const pos = () => ids.map((id) => { const n = e.getNode(id); return [Math.round(n.x), Math.round(n.y)]; });
    const context = {
      engine: e, toolRef: { current: "select" }, targetNodeIdRef: { current: null },
      nudgedRef: { current: false },
    };
    const press = (key, shiftKey = false) => handleDrawingShortcut(
      { key, shiftKey, preventDefault() {}, metaKey: false, ctrlKey: false, altKey: false },
      context,
    );
    const before = pos();
    press("ArrowRight"); press("ArrowRight"); press("ArrowRight");
    finishNudge(context.nudgedRef);
    const afterBurst = pos();
    await e.undo();
    const afterUndo = pos();
    await e.redo();
    const afterRedo = pos();

    press("ArrowRight", true); press("ArrowRight", true);
    finishNudge(context.nudgedRef);
    const afterShift = pos();
    await e.undo();
    const shiftUndo = pos();
    return { before, afterBurst, afterUndo, afterRedo, afterShift, shiftUndo };
  });
  console.log(JSON.stringify(result));
  const shift = (list, dx) => list.map(([x, y]) => [x + dx, y]);
  assert.deepEqual(result.afterBurst, shift(result.before, 3), "three presses move 1px each");
  assert.deepEqual(result.afterUndo, result.before, "one undo reverts the whole nudge burst");
  assert.deepEqual(result.afterRedo, result.afterBurst);
  assert.deepEqual(result.afterShift, shift(result.afterBurst, 20), "Shift moves 10px per press");
  assert.deepEqual(result.shiftUndo, result.afterBurst, "one undo reverts the Shift burst");
});
