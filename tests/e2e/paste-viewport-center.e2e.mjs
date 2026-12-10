import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const source = e.addRectAt({ x: 10, y: 10 });
    e.updateNode(source.id, { width: 100, height: 50, fill: "#00ff00" });
    e.selectExactly([source.id]);
    e.copy();
    const stage = document.querySelector('[data-ui-guide="artwork"]') ?? document.querySelector('[data-testid="editor-page"]');
    const pasteAt = async (viewport) => {
      e.setViewport(viewport);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const before = new Set(e.getDocument().nodes.map((n) => n.id));
      e.paste();
      const pasted = e.getDocument().nodes.find((n) => !before.has(n.id));
      const rect = stage.getBoundingClientRect();
      const expected = e.toDocPoint(rect.left + stage.clientWidth / 2, rect.top + stage.clientHeight / 2);
      return {
        viewport,
        expected: { x: Math.round(expected.x), y: Math.round(expected.y) },
        center: { x: Math.round(pasted.x + pasted.width / 2), y: Math.round(pasted.y + pasted.height / 2) },
        size: [pasted.width, pasted.height],
      };
    };
    const near = await pasteAt({ zoom: 1.75, panX: -120, panY: 60 });
    const zoomedOut = await pasteAt({ zoom: 0.5, panX: 200, panY: 100 });
    return { near, zoomedOut };
  });
  console.log(JSON.stringify(result));
  for (const [name, run] of Object.entries(result)) {
    assert.deepEqual(run.size, [100, 50], `${name}: the pasted size is unchanged`);
    assert.ok(Math.abs(run.center.x - run.expected.x) <= 1, `${name}: x center ${JSON.stringify(run)}`);
    assert.ok(Math.abs(run.center.y - run.expected.y) <= 1, `${name}: y center ${JSON.stringify(run)}`);
  }
});
