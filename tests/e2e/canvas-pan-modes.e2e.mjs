// Select-tool left drag marquees on empty canvas; panning is Space+drag,
// middle-button drag or the trackpad/wheel. Each path is checked separately so
// one gesture cannot hide a regression in another.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const checks = [];
  const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const camera = () => page.evaluate(async () => ({ ...(await import("/src/store/design_store.js")).useDesignStore.getState().editorCamera }));
  const emptyPoint = () => page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    for (const [x, y] of [[0.55, 0.75], [0.6, 0.8], [0.5, 0.85], [0.7, 0.65]]) {
      const point = { x: stage.left + stage.width * x, y: stage.top + stage.height * y };
      const target = document.elementFromPoint(point.x, point.y);
      if (target && !target.closest('[data-editor-artboard], button, input, [role="dialog"], [data-testid="editor-properties-panel"], [data-testid="editor-layers-panel"]')) return point;
    }
    throw new Error("No reachable empty canvas point");
  });

  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), width: 600, height: 400, isCanvasRoot: false, backgroundColor: "#ffffff",
      nodes: [{ ...createRectNode({ x: 80, y: 80, width: 80, height: 60, fill: "#ff0000" }), id: "pan-target" }] });
    e.selectExactly([]); e.setTool("select");
    window.__panAuditStore = useDesignStore;
    useDesignStore.setState({ editorCamera: { zoom: 0.8, panX: 300, panY: 160 } });
  });
  // setDoc can recreate the engine; wait for the new instance and its
  // artboard instead of reading a stale/null test hook.
  await page.waitForFunction(() => Boolean(window.__vooEditor) && Boolean(document.querySelector("[data-editor-artboard]")), null, { timeout: 15000 });
  await settled();

  const board = await page.evaluate(() => {
    const rect = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  });
  const target = { x: board.left + board.width * (120 / 600), y: board.top + board.height * (110 / 400) };
  const empty = await emptyPoint();

  // 1. Empty-canvas left drag marquees and selects, without moving the camera.
  const beforeMarquee = await camera();
  const targetBox = await page.evaluate(() => { const node = window.__vooEditor.getNode("pan-target"); return { x: node.x, y: node.y }; });
  await page.mouse.move(empty.x, empty.y); await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.mouse.up(); await settled();
  assert.deepEqual(await page.evaluate(() => window.__vooEditor.getSelectedIds()), ["pan-target"]);
  assert.deepEqual(await camera(), beforeMarquee, "marquee must not pan");
  assert.deepEqual(await page.evaluate(() => { const node = window.__vooEditor.getNode("pan-target"); return { x: node.x, y: node.y }; }), targetBox, "marquee must not move the artwork");
  checks.push("left drag on empty canvas marquees and selects without panning");

  // The contextual island mounts/unmounts with the selection. Toggle it
  // repeatedly: a hook-count change would unmount the editor here.
  for (let round = 0; round < 3; round += 1) {
    await page.mouse.click(empty.x, empty.y); await settled();
    assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true, `editor survives deselect round ${round}`);
    await page.mouse.move(empty.x, empty.y); await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 6 });
    await page.mouse.up(); await settled();
    assert.deepEqual(await page.evaluate(() => window.__vooEditor.getSelectedIds()), ["pan-target"]);
    assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true, `editor survives reselect round ${round}`);
  }
  checks.push("repeated island mount/unmount keeps the editor alive");

  // 2a. Space+drag pans.
  const beforeSpace = await camera();
  await page.keyboard.down("Space");
  await page.mouse.move(empty.x, empty.y); await page.mouse.down();
  await page.mouse.move(empty.x + 40, empty.y + 30, { steps: 6 }); await page.mouse.up();
  await page.keyboard.up("Space"); await settled();
  assert.equal((await camera()).panX, beforeSpace.panX + 40);
  assert.equal((await camera()).panY, beforeSpace.panY + 30);
  checks.push("Space+drag pans");

  // 2b. Middle-button drag pans.
  const beforeMiddle = await camera();
  await page.mouse.move(empty.x, empty.y); await page.mouse.down({ button: "middle" });
  await page.mouse.move(empty.x - 35, empty.y - 25, { steps: 6 }); await page.mouse.up({ button: "middle" });
  await settled();
  assert.equal((await camera()).panX, beforeMiddle.panX - 35);
  assert.equal((await camera()).panY, beforeMiddle.panY - 25);
  checks.push("middle-button drag pans");

  // 3. Trackpad/wheel keeps panning and never zooms.
  const beforeWheel = await camera();
  await page.mouse.move(empty.x, empty.y); await page.mouse.wheel(20, 45);
  await page.waitForFunction(previous => window.__panAuditStore.getState().editorCamera.panY !== previous, beforeWheel.panY);
  await settled();
  const afterWheel = await camera();
  assert.notEqual(afterWheel.panY, beforeWheel.panY, "wheel/trackpad pans");
  assert.equal(afterWheel.zoom, beforeWheel.zoom, "wheel/trackpad does not zoom");
  checks.push("trackpad/wheel pans without zooming");

  console.log(JSON.stringify({ passed: checks }));
});
