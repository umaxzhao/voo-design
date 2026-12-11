import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const nodeId = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addRectAt({ x: 100, y: 100 });
    e.updateNode(node.id, { width: 40, height: 40 });
    e.selectExactly([node.id]);
    return node.id;
  });
  await page.evaluate(() => window.dispatchEvent(new Event("voo:toggle-motion-timeline")));
  const panel = page.getByTestId("editor-motion-timeline");
  await panel.getByTestId("motion-easing-trigger").waitFor({ timeout: 15000 }).catch(() => {});
  // Add a keyframe at the playhead via the first row's diamond button.
  const addButtons = panel.getByRole("button", { name: /add keyframe/i });
  assert.ok(await addButtons.count() > 0, "a keyframe add button is present");
  await addButtons.first().click();
  await page.waitForTimeout(300);
  const easing = () => page.evaluate((id) => {
    const n = window.__vooEditor.getNode(id);
    return (n?.animations ?? []).flatMap((t) => t.keyframes.map((f) => f.easing ?? null));
  }, nodeId);
  const seeded = await easing();
  await panel.getByTestId("motion-easing-trigger").click();
  const handle = page.getByTestId("bezier-handle-1");
  await handle.waitFor({ timeout: 10000 });
  const read = () => page.evaluate(() => document.querySelector('[data-testid="bezier-easing-editor"]')?.textContent ?? "");
  await handle.focus();
  const before = await read();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(200);
  const afterArrow = await read();
  await page.keyboard.press("Shift+ArrowUp");
  await page.waitForTimeout(200);
  const afterShift = await read();
  const finalEasing = await easing();
  console.log(JSON.stringify({ seeded, before, afterArrow, afterShift, finalEasing }));
  assert.notEqual(afterArrow, before, "an arrow key moves the handle");
  assert.notEqual(afterShift, afterArrow, "Shift+arrow moves it further");
  assert.ok(finalEasing.some((value) => typeof value === "string" && value.startsWith("cubic-bezier")), "the easing becomes custom");
});
