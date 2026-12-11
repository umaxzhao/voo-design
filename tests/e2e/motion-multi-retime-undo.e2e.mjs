import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { retimeMotionKeyframes } = await import("/src/canvas/editor/scene-motion.js");
    const e = window.__vooEditor;
    const doc = { ...e.getDocument(), nodes: [{
      id: "n", kind: "rect", x: 0, y: 0, width: 10, height: 10,
      animations: [{ property: "opacity", keyframes: [
        { time: 0, value: 0 }, { time: 1, value: 0.5 }, { time: 2, value: 1 },
      ] }],
    }] };
    e.setDoc(doc, { name: "Seed" });
    const times = () => e.getNode("n").animations[0].keyframes.map((f) => f.time).sort((a, b) => a - b);
    const before = times();
    e.setDoc(retimeMotionKeyframes(e.getDocument(), [
      { nodeId: "n", property: "opacity", time: 0 },
      { nodeId: "n", property: "opacity", time: 1 },
    ], 0.5), { name: "Move two" });
    const moved = times();
    await e.undo();
    const undo = times();
    await e.redo();
    const redo = times();
    return { before, moved, undo, redo };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.before, [0, 1, 2]);
  assert.deepEqual(result.moved, [0.5, 1.5, 2]);
  assert.deepEqual(result.undo, result.before, "one undo restores every retimed keyframe");
  assert.deepEqual(result.redo, result.moved);
});
