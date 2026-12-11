import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addRectAt({ x: 100, y: 100 });
    e.selectExactly([node.id]);
  });
  await page.evaluate(() => window.dispatchEvent(new Event("voo:toggle-motion-timeline")));
  const panel = page.getByTestId("editor-motion-timeline");
  await panel.waitFor({ timeout: 15000 });
  const playhead = page.getByTestId("motion-playhead");
  const readTime = () => playhead.evaluate((input) => Number(input.value));
  // Focus lives inside the timeline, so the editor yields the arrows to it.
  await panel.getByTestId("motion-play").focus();
  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="motion-playhead"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setValue.call(input, "1");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForTimeout(200);
  const start = await readTime();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(150);
  const stepped = await readTime();
  await page.keyboard.press("Shift+ArrowRight");
  await page.waitForTimeout(150);
  const jumped = await readTime();
  await page.keyboard.press("Home");
  await page.waitForTimeout(150);
  const home = await readTime();
  await page.keyboard.press("End");
  await page.waitForTimeout(150);
  const end = await readTime();
  console.log(JSON.stringify({ start, stepped, jumped, home, end }));
  assert.ok(stepped > start, "ArrowRight moves the playhead forward");
  assert.ok(jumped > stepped, "Shift+ArrowRight moves it further");
  assert.equal(home, 0, "Home jumps to the start");
  assert.ok(end > 0, "End jumps to the duration");
});
