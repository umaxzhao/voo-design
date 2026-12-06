import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const timeline = page.getByTestId("editor-motion-timeline");
  assert.equal(await timeline.count(), 0, "the timeline is closed when a design opens");
  const shape = await page.evaluate(() => {
    const editor = window.__vooEditor;
    const node = editor.addRectAt({ x: 20, y: 40 });
    editor.updateNode(node.id, { x: 20, y: 40, width: 60, height: 40, fill: "#b2ffd6" });
    editor.selectExactly([node.id]);
    return node.id;
  });
  const more = page.getByTestId("editor-more-menu-trigger");
  await more.click();
  await page.getByTestId("editor-toggle-motion").click({ timeout: 4000 });
  await timeline.waitFor();
  await page.getByTestId("motion-keyframe").click();
  const seek = async (seconds) => {
    await page.getByTestId("motion-playhead").fill(String(seconds));
    await page.waitForFunction((time) => window.__vooEditor.getMotionPreviewTime() === time, seconds);
  };
  await seek(2);
  await page.getByTestId("motion-value").fill("120");
  await page.getByTestId("motion-value").press("Enter");
  await seek(1);
  const state = await page.evaluate((id) => {
    const editor = window.__vooEditor;
    return {
      preview: editor.getPresentedDocument().nodes.find(node => node.id === id).x,
      canonical: editor.getDocument().nodes.find(node => node.id === id).x,
      frames: editor.getDocument().nodes.find(node => node.id === id).animations[0].keyframes,
    };
  }, shape);
  assert.equal(state.preview, 70);
  assert.equal(state.canonical, 20);
  assert.deepEqual(state.frames.map(({ time, value }) => [time, value]), [[0, 20], [2, 120]]);
  const pixels = await page.evaluate((id) => {
    const editor = window.__vooEditor;
    const surface = document.createElement("canvas");
    editor.renderLayerPass(surface, [id], {
      stageWidth: 240, stageHeight: 120, viewport: { zoom: 1, panX: 0, panY: 0 },
    });
    const ctx = surface.getContext("2d");
    const dpr = surface.width / 240;
    return [30, 80].map(x => Array.from(ctx.getImageData(x * dpr, 50 * dpr, 1, 1).data));
  }, shape);
  assert.deepEqual(pixels, [[0, 0, 0, 0], [178, 255, 214, 255]]);
  await page.getByTestId("motion-play").click();
  await page.waitForFunction(() => window.__vooEditor.getMotionPreviewTime() > 1.08);
  await page.getByTestId("motion-play").click();
  await page.getByTestId("motion-close").click();
  await timeline.waitFor({ state: "hidden" });
  await page.waitForFunction(() => window.__vooEditor.getMotionPreviewTime() === null);
  assert.equal(await page.evaluate(id => window.__vooEditor.getPresentedDocument().nodes.find(node => node.id === id).x, shape), 20);
  console.log("PASS timeline on demand, keyframes, interpolation, playback and closing without baking motion");
});
