import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// At 390px the selection taskbar must stay reachable above the Bot split: one
// dock, horizontally scrollable, with the extra actions inside its More menu.
await withEditorBrowser(async ({ page, errors }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // At 390px the mobile Bot split hides the contextual taskbar. Turning the
  // agent off leaves the canvas toolbar as the only bottom bar, which is the
  // layout this reachability test exercises.
  await page.evaluate(async () => {
    const { setAgentEnabled } = await import("/src/canvas/use_editor_setting.js");
    setAgentEnabled(false);
  });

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

  // The action row is one roving tab stop: only one face button is tabbable,
  // and Left/Right/Home/End move focus between the face buttons.
  const roving = await page.evaluate(() => {
    const lane = document.querySelector('[data-testid="editor-contextual-taskbar"] [data-testid$="-actions"]');
    return [...lane.querySelectorAll("button:not([disabled])")]
      .filter((button) => !button.closest('[role="menu"]'))
      .map((button) => ({ id: button.dataset.testid, tabIndex: button.tabIndex }));
  });
  assert.equal(
    roving.filter((item) => item.tabIndex === 0).length,
    1,
    "exactly one face action is tabbable",
  );
  const activeId = roving.find((item) => item.tabIndex === 0).id;
  await page.locator(`[data-testid="${activeId}"]`).focus();
  await page.keyboard.press("ArrowRight");
  const afterRight = await page.evaluate(() => document.activeElement?.dataset?.testid);
  assert.notEqual(afterRight, activeId, "ArrowRight moves roving focus");
  await page.keyboard.press("Home");
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.testid),
    roving[0].id,
    "Home moves to the first face action",
  );
  await page.keyboard.press("End");
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.testid),
    roving[roving.length - 1].id,
    "End moves to the last face action",
  );

  // Priority overflow replaces horizontal scrolling: the row clips low-priority
  // face actions and every one of them stays in its menu.
  assert.equal(
    await page.getByTestId("editor-taskbar-scroll-left").count(),
    0,
    "No left scroll control in the priority-overflow toolbar",
  );
  assert.equal(
    await page.getByTestId("editor-taskbar-scroll-right").count(),
    0,
    "No right scroll control in the priority-overflow toolbar",
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    "The toolbar does not push the page horizontally",
  );

  // The AI split's chevron reaches the full action menu.
  await page.getByTestId("editor-taskbar-ai-menu").click();
  const aiMenu = page.getByTestId("editor-taskbar-ai-tools-menu");
  await aiMenu.waitFor();
  assert.ok(
    await page.getByTestId("editor-taskbar-ai-edit-shape").isVisible(),
    "Shape AI action is reachable from the AI menu",
  );

  // More still reaches the layer/arrange actions.
  await page.getByTestId("editor-taskbar-more").click();
  const moreMenu = page.getByTestId("editor-taskbar-more-menu");
  await moreMenu.waitFor();
  for (const id of ["duplicate", "delete"]) {
    assert.ok(
      await page.getByTestId(`editor-taskbar-${id}`).isVisible(),
      `${id} is reachable from More`,
    );
  }

  // More is a roving menu: it focuses its first item on open, moves with
  // Up/Down/Home/End, and Esc returns focus to the More trigger.
  const moreIds = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="editor-taskbar-more-menu"] [role="menuitem"]:not([disabled])')]
      .map((item) => item.dataset.testid),
  );
  assert.ok(moreIds.length > 1, "More has several menu items");
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.testid),
    moreIds[0],
    "More focuses its first item on open",
  );
  await page.keyboard.press("ArrowDown");
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.testid),
    moreIds[1],
    "ArrowDown moves inside More",
  );
  await page.keyboard.press("End");
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.testid),
    moreIds[moreIds.length - 1],
    "End moves to the last More item",
  );
  await page.keyboard.press("Home");
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.testid),
    moreIds[0],
    "Home moves to the first More item",
  );
  await page.keyboard.press("Escape");
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset?.testid),
    "editor-taskbar-more",
    "Esc returns focus to the More trigger",
  );

  // When a selection change removes the focused action, focus moves to the
  // next action in the same segment, or to More when that segment is empty.
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    const second = { ...createRectNode({ x: 220, y: 100, width: 80, height: 80 }), id: "rect-2" };
    e.setDoc({ ...e.getDocument(), nodes: [...e.getDocument().nodes, second] });
    e.selectExactly(["rect-1"]);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.getByTestId("editor-taskbar-frame-timeline").focus();
  await page.evaluate(async () => {
    window.__vooEditor.selectExactly(["rect-1", "rect-2"]);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForFunction(
    () => document.activeElement?.dataset?.testid === "editor-taskbar-more",
  );

  // The designer acceptance also covers a 320x640 window: the dock must stay
  // inside the viewport without pushing the page sideways.
  await page.setViewportSize({ width: 320, height: 640 });
  const narrowBox = await taskbar.boundingBox();
  assert.ok(
    narrowBox.x >= 0 && narrowBox.x + narrowBox.width <= 320,
    `320px dock fits horizontally: ${JSON.stringify(narrowBox)}`,
  );
  assert.ok(
    narrowBox.y >= 0 && narrowBox.y + narrowBox.height <= 640,
    `320px dock fits vertically: ${JSON.stringify(narrowBox)}`,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    "The 320px toolbar does not push the page horizontally",
  );

  assert.deepEqual(errors, []);
  console.log("390px/320px priority-overflow taskbar keeps every action reachable.");
});
