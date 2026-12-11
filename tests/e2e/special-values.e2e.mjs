import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const snapshot = () => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="editor-properties-panel"]');
    return {
      panel: Boolean(panel),
      text: panel?.innerText.slice(0, 500) ?? "",
      inputs: [...(panel?.querySelectorAll("input[role=spinbutton], input[type=text], input[type=number]") ?? [])].map((input) => ({ label: input.getAttribute("aria-label"), value: input.value, placeholder: input.placeholder })),
      hasNaN: /NaN|Infinity/.test([...document.querySelectorAll('[data-testid="editor-properties-panel"] input')].map((input) => input.value).join("|")),
    };
  });
  const seed = async (patch, count = 1) => {
    await page.evaluate(async ({ patch, count }) => {
      const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
      const { useDesignStore } = await import("/src/store/design_store.js");
      const e = window.__vooEditor;
      e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: Array.from({ length: count }, (_, index) => ({
        ...createRectNode({ x: 100 + index * 150, y: 100, width: 80, height: 60 }),
        id: `node-${index}`, ...patch,
      })) });
      e.selectExactly(Array.from({ length: count }, (_, index) => `node-${index}`));
      useDesignStore.setState({ editorCamera: { zoom: 1, panX: 120, panY: 80 }, pendingArtboardFitId: null });
    }, { patch, count });
    await page.waitForTimeout(300);
  };
  const results = {};
  await seed({ fill: "transparent" }); results.noFill = await snapshot();
  await seed({ fill: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)" }); results.gradient = await snapshot();
  const imageId = await page.evaluate(async () => {
    const e = window.__vooEditor;
    const canvas = document.createElement("canvas"); canvas.width = 20; canvas.height = 20; canvas.getContext("2d").fillRect(0, 0, 20, 20);
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(",")[1]), (c) => c.charCodeAt(0));
    await e.insertImage(new File([bytes], "probe.png", { type: "image/png" }));
    return e.getDocument().nodes.find((n) => n.kind === "image")?.imageId;
  });
  await seed({ fill: "transparent", fills: [{ id: "img", imageId, fill: "transparent", opacity: 1, visible: true }] }); results.imageFill = await snapshot();
  await seed({}, 2); results.mixed = await snapshot();
  await seed({ x: NaN, y: Infinity, opacity: NaN }); results.nonFinite = await snapshot();
  for (const key of Object.keys(results)) assert.equal(results[key].hasNaN, false, `${key} shows NaN/Infinity`);
  assert.match(results.gradient.text, /Gradient/, "gradient fill is labelled");
  assert.match(results.imageFill.text, /Image/, "image fill is labelled");
  assert.equal(results.mixed.inputs.find((input) => input.label === "X")?.placeholder, "Mixed", "mixed X shows Mixed");
  const nonFinite = Object.fromEntries(results.nonFinite.inputs.map((input) => [input.label, input.value]));
  assert.equal(nonFinite.X, "0"); assert.equal(nonFinite.Y, "0"); assert.equal(nonFinite.Opacity, "0");
  console.log(JSON.stringify({ passed: ["no fill", "gradient", "image fill", "mixed", "non-finite guard"], nonFinite }));
});
