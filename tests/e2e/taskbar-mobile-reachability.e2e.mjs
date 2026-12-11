import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// At 390px the selection taskbar must stay reachable above the Bot split: one
// dock, horizontally scrollable, with the extra actions inside its More menu.
await withEditorBrowser(async ({ page, errors }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  // An image selection has the widest action set, so the bar really overflows.
  await page.evaluate(async () => {
    const { createImageNode } = await import("/src/canvas/editor/scene_model.js");
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pS8AAAAASUVORK5CYII=";
    const e = window.__vooEditor;
    const image = { ...createImageNode({ x: 100, y: 100, width: 100, height: 100, src: png }), id: "img-1" };
    e.setDoc({ ...e.getDocument(), nodes: [image] });
    e.select("img-1");
  });

  const taskbar = page.getByTestId("editor-contextual-taskbar");
  await taskbar.waitFor();

  const inViewport = (box, width, height = 844) =>
    Boolean(box) && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;

  // The bar overflows at 390px, so it offers visible scroll controls.
  const rightScroll = page.getByTestId("editor-taskbar-scroll-right");
  assert.ok(await rightScroll.isVisible(), "Scroll right control is visible when taskbar items overflow");

  // The last action starts beyond the right boundary and becomes reachable.
  const moreBtn = page.getByTestId("editor-taskbar-more");
  const initialBox = await moreBtn.boundingBox();
  assert.ok(initialBox.x + initialBox.width > 390, "More is initially past the screen boundary");

  await rightScroll.click();
  if (await rightScroll.isVisible().catch(() => false)) await rightScroll.click();
  assert.ok(inViewport(await moreBtn.boundingBox(), 390), "More is inside the 390px viewport after scrolling");

  // Extra selection actions live in the More menu rather than a second dock.
  await moreBtn.click();
  await page.getByTestId("editor-taskbar-more-menu").waitFor();
  for (const id of ["duplicate", "lock", "hide", "delete"]) {
    const item = page.getByTestId(`editor-taskbar-${id}`);
    assert.ok(await item.isVisible(), `${id} is reachable from the More menu`);
    assert.ok(inViewport(await item.boundingBox(), 390), `${id} stays inside the 390px viewport`);
  }
  await page.keyboard.press("Escape");

  // The left control brings the first actions back into view.
  const leftScroll = page.getByTestId("editor-taskbar-scroll-left");
  assert.ok(await leftScroll.isVisible(), "Scroll left control is visible after scrolling right");
  await leftScroll.click();
  if (await leftScroll.isVisible().catch(() => false)) await leftScroll.click();
  assert.ok(
    inViewport(await page.getByTestId("editor-taskbar-chatgpt-web").boundingBox(), 390),
    "Initial items are back inside the 390px viewport",
  );

  assert.deepEqual(errors, []);
  console.log("390px taskbar reachable above the Bot split via visible navigation and More.");
});
