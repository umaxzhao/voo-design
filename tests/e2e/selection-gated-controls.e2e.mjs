// The inspector is selection-gated: mask/fill/stroke actions are absent (not
// disabled placeholders) with no selection, and enabled once an object is picked.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const collect = () => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="editor-properties-panel"]');
    const rows = [...(panel?.querySelectorAll("button") ?? [])].map((button) => ({
      label: button.getAttribute("aria-label") || button.innerText.trim(),
      disabled: button.disabled,
      ariaDisabled: button.getAttribute("aria-disabled"),
      title: button.getAttribute("title"),
    }));
    const pick = (pattern) => rows.filter((row) => pattern.test(row.label));
    return {
      mask: pick(/^New Mask$/i),
      fill: pick(/^Add fill$/i),
      stroke: pick(/^Add stroke$/i),
    };
  });
  const seed = async (kind) => page.evaluate(async ({ kind }) => {
    const model = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    const node = kind === "image"
      ? { ...model.createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "target", name: "Target", kind: "image", fill: "transparent" }
      : { ...model.createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "target", name: "Target" };
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, nodes: [node] });
    e.selectExactly([]);
  }, { kind });
  const select = () => page.evaluate(() => window.__vooEditor.selectExactly(["target"]));

  await seed("rect"); await page.waitForTimeout(250);
  const none = await collect();
  assert.equal(none.mask.length, 0, "no mask placeholder without a selection");
  assert.equal(none.fill.length, 0, "no fill placeholder without a selection");
  assert.equal(none.stroke.length, 0, "no stroke placeholder without a selection");

  await select(); await page.waitForTimeout(250);
  const selected = await collect();
  for (const key of ["mask", "fill", "stroke"]) {
    assert.equal(selected[key].length, 1, `${key} appears with a selection`);
    assert.equal(selected[key][0].disabled, false, `${key} is enabled`);
    assert.equal(selected[key][0].ariaDisabled, null, `${key} has no aria-disabled`);
  }
  console.log(JSON.stringify({ passed: ["absent without selection", "enabled with selection"], none, selected }));
});
