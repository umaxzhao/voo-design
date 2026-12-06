import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, errors }) => {

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(async () => {
      const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
      const e = window.__vooEditor;
      const rect = { ...createRectNode({ x: 100, y: 100, width: 100, height: 100 }), id: "rect-1" };
      e.setDoc({ ...e.getDocument(), nodes: [rect] });
      e.selectExactly([rect.id]);
    });

    const layers = page.getByTestId("mobile-edit-layers");
    if (!(await layers.isVisible())) await page.getByTestId("mobile-tools-toggle").click();
    await layers.waitFor();
    const box = await layers.boundingBox();
    assert.ok(box.x >= -1 && box.x + box.width <= width + 1,
      `Layer controls stay in the ${width}px viewport`);
    await layers.getByRole("button", { name: "Duplicate", exact: true }).click();
    assert.equal(await page.evaluate(() => window.__vooEditor.getDocument().nodes.length), 2);
    await layers.getByRole("button", { name: "Delete", exact: true }).click();
    assert.equal(await page.evaluate(() => window.__vooEditor.getDocument().nodes.length), 1);
  }
  assert.deepEqual(errors, []);
  console.log("320px and 390px mobile layer tools duplicate and delete a real layer.");
});
