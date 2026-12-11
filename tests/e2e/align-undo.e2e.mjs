import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { alignNodes, distributeNodes } = await import("/src/canvas/editor/align_ops.js");
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 4; i += 1) {
      const node = e.addRectAt({ x: 100 + i * i * 25, y: 100 + i * 30 });
      e.updateNode(node.id, { width: 40 + i * 10, height: 30 + i * 5 });
      ids.push(node.id);
    }
    const pos = () => ids.map((id) => { const n = e.getNode(id); return n ? [Math.round(n.x), Math.round(n.y)] : null; });
    const run = async (fn, arg) => {
      const before = pos();
      e.selectExactly(ids);
      e.layoutSelection(fn, arg);
      const after = pos();
      await e.undo();
      const undo = pos();
      await e.redo();
      const redo = pos();
      return { before, after, undo, redo };
    };
    return {
      distributeH: await run(distributeNodes, "horizontal"),
      alignLeft: await run(alignNodes, "left"),
      alignMiddle: await run(alignNodes, "middle"),
    };
  });
  console.log(JSON.stringify(result));
  for (const [name, step] of Object.entries(result)) {
    assert.notDeepEqual(step.after, step.before, `${name} changes positions`);
    assert.deepEqual(step.undo, step.before, `${name}: one undo restores every position`);
    assert.deepEqual(step.redo, step.after, `${name}: redo restores the aligned layout`);
  }
});
