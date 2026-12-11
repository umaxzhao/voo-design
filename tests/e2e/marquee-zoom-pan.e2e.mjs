import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const ids = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    return [
      { x: 100, y: 100 }, { x: 300, y: 100 }, { x: 600, y: 100 },
    ].map((point) => {
      const node = e.addRectAt(point);
      e.updateNode(node.id, { width: 50, height: 50 });
      return node.id;
    });
  });

  const marquee = async (viewport, from, to) => {
    const points = await page.evaluate(({ viewport, from, to }) => {
      const e = window.__vooEditor;
      e.setViewport(viewport);
      e.selectExactly([]);
      const a = e.toScreenPoint(from.x, from.y);
      const b = e.toScreenPoint(to.x, to.y);
      return { a, b };
    }, { viewport, from, to });
    await page.mouse.move(points.a.x, points.a.y);
    await page.mouse.down();
    await page.mouse.move(points.b.x, points.b.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    return page.evaluate(() => window.__vooEditor.getSelectedIds().sort());
  };

  const near = await marquee({ zoom: 1.5, panX: -50, panY: 80 }, { x: 80, y: 80 }, { x: 380, y: 180 });
  const far = await marquee({ zoom: 0.5, panX: 200, panY: -50 }, { x: 580, y: 80 }, { x: 680, y: 180 });
  console.log(JSON.stringify({ near, far, expectedNear: [ids[0], ids[1]].sort(), expectedFar: [ids[2]] }));
  assert.deepEqual(near, [ids[0], ids[1]].sort(), "the marquee hits exactly the two nearby layers");
  assert.deepEqual(far, [ids[2]], "a different zoom/pan maps the same world region correctly");
});
