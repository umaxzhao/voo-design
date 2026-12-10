import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { nodeAABB } = await import("/src/canvas/editor/scene_geometry.js");
    const { createImageNode } = await import("/src/canvas/editor/scene_doc_factory.js");
    const { createTextNode } = await import("/src/canvas/editor/scene_model_text_effects.js");
    const { createPathNode } = await import("/src/canvas/editor/scene_model_paths.js");
    const { createGroupNode } = await import("/src/canvas/editor/scene_model_groups.js");
    const e = window.__vooEditor;
    e.setTool("select");

    const image = createImageNode({ x: 100, y: 100, width: 80, height: 60, imageId: "img-1", src: null });
    const path = createPathNode({ points: [[300, 200], [360, 230], [320, 290]], stroke: "#ff0000", strokeWidth: 3, closed: true });
    const text = createTextNode({ x: 500, y: 300, text: "Hello", fill: "#ffffff", fontSize: 32 });
    const inner = createGroupNode({ x: 700, y: 400, width: 120, height: 90 });
    const childA = { ...createImageNode({ x: 700, y: 400, width: 50, height: 40, imageId: "img-2" }), parentId: inner.id };
    const childB = { ...createPathNode({ points: [[780, 450], [820, 470], [790, 490]], stroke: "#00ff00", strokeWidth: 2, closed: true }), parentId: inner.id };

    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, nodes: [image, path, text, inner, childA, childB] }, { name: "Mixed document" });
    e.selectExactly([image.id, path.id, text.id, inner.id]);
    const groupId = e.groupSelection();
    const group = e.getNode(groupId);
    const children = e.getDocument().nodes.filter((n) => n.parentId === groupId);
    const boxes = children.map(nodeAABB).filter(Boolean);
    const union = boxes.reduce((u, b) => ({ x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), right: Math.max(u.right, b.x + b.width), bottom: Math.max(u.bottom, b.y + b.height) }), { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity });
    return {
      group: { x: group.x, y: group.y, width: group.width, height: group.height },
      union: { x: union.x, y: union.y, width: union.right - union.x, height: union.bottom - union.y },
      childKinds: children.map((n) => n.kind).sort(),
      childCount: children.length,
    };
  });
  console.log(JSON.stringify(result));
  const close = (a, b) => Math.abs(a - b) < 0.51;
  for (const key of ["x", "y", "width", "height"]) {
    assert.ok(close(result.group[key], result.union[key]), `${key}: ${result.group[key]} vs ${result.union[key]}`);
  }
  assert.ok(result.group.width > 0 && result.group.height > 0, "the group is not 0x0");
  assert.equal(result.childCount, 4);
});
