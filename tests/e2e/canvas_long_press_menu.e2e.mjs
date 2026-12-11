// Touch long-press on the canvas opens the same context menu as right-click;
// moving the finger or lifting early must cancel it.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  const touch = (type, points = []) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, index) => ({ x: point.x, y: point.y, id: index + 1 })),
  });
  const stage = await page.evaluate(() => {
    const rect = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  });
  const menuOpen = () => page.evaluate(() => Boolean(document.querySelector('[data-editor-context-surface="root"]')));
  const point = { x: stage.x + stage.w / 2, y: stage.y + stage.h / 2 };
  const passed = [];

  // 1. A held finger opens the canvas menu.
  await touch("touchStart", [point]);
  await page.waitForTimeout(700);
  const opened = await menuOpen();
  await touch("touchEnd", []);
  assert.ok(opened, "long-press did not open the canvas context menu");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  assert.equal(await menuOpen(), false, "Escape did not close the canvas menu");
  passed.push("long-press opens canvas menu");

  // 2. Dragging cancels the press.
  await touch("touchStart", [point]);
  for (let step = 1; step <= 5; step += 1) {
    await touch("touchMove", [{ x: point.x + step * 10, y: point.y + step * 6 }]);
    await page.waitForTimeout(20);
  }
  await page.waitForTimeout(700);
  const afterDrag = await menuOpen();
  await touch("touchEnd", []);
  assert.equal(afterDrag, false, "menu opened even though the finger moved");
  passed.push("movement cancels long-press");

  // 3. A short tap does not open it.
  await touch("touchStart", [point]);
  await page.waitForTimeout(150);
  await touch("touchEnd", []);
  await page.waitForTimeout(500);
  assert.equal(await menuOpen(), false, "short tap opened the canvas menu");
  passed.push("short tap does not open menu");

  // 4. Long-press over a shape selects it and opens the menu.
  const docPoint = await page.evaluate((target) => window.__vooEditor.toDocPoint(target.x, target.y), point);
  await page.evaluate((doc) => {
    const editor = window.__vooEditor;
    editor.setDoc({
      ...editor.getDocument(),
      isCanvasRoot: true,
      nodes: [{ id: "press-rect", kind: "rect", visible: true, x: doc.x - 60, y: doc.y - 40, width: 120, height: 80, fill: "#ff5a1f", name: "Press Rect" }],
    });
    editor.selectExactly([]);
  }, docPoint);
  await page.waitForTimeout(400);
  await touch("touchStart", [point]);
  await page.waitForTimeout(700);
  const hitOpened = await menuOpen();
  const selected = await page.evaluate(() => window.__vooEditor.getSelectedIds());
  await touch("touchEnd", []);
  assert.ok(hitOpened, "long-press over a shape did not open the menu");
  assert.ok(selected.includes("press-rect"), `long-press did not select the shape: ${JSON.stringify(selected)}`);
  passed.push("long-press selects the shape under the finger");

  console.log(JSON.stringify({ passed }));
}, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
