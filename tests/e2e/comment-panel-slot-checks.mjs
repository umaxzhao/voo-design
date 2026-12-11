import assert from "node:assert/strict";

/** A single shared inspector rail must survive resize, close and launcher-host remount. */
export async function checkCommentPanelSlot(page) {
  const editor = page.getByTestId("design-editor");
  const rail = page.getByTestId("editor-properties-panel");
  const panel = page.getByTestId("editor-comments-panel");
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  for (const width of [1600, 900, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await settle();
    const before = await page.evaluate(() => ({ doc: JSON.stringify(window.__vooEditor.getDocument()), ids: window.__vooEditor.getSelectedIds() }));
    const launcher = page.getByTestId("editor-comments-toggle");
    assert.equal(await launcher.count(), 1);
    const button = await launcher.boundingBox();
    if (width > 640) {
      // Wide layouts host the launcher in the title-bar actions beside Share.
      const actions = await page.getByTestId("editor-top-bar-actions").boundingBox();
      assert.ok(button.x >= actions.x && button.x + button.width <= actions.x + actions.width && button.x + button.width <= width);
      assert.ok(Math.abs(button.y + button.height / 2 - actions.y - actions.height / 2) < 2);
    } else {
      // The top toolbar is hidden on phones; the entry moves by the mobile tools button.
      assert.ok(button.width >= 32 && button.height >= 32, `Mobile comments target ${JSON.stringify(button)}`);
      assert.ok(button.x + button.width <= width && button.y + button.height <= 900,
        "Comments stay reachable on mobile");
    }
    if (width === 1600) {
      await page.locator('[data-page-switcher-trigger]').click();
      await page.getByTestId("page-switcher").locator("section").waitFor();
    }
    await launcher.click();
    await panel.waitFor();
    assert.equal(await page.getByTestId("page-switcher").locator("section").count(), 0,
      "Opening comments still dismisses page navigation");
    assert.equal(await rail.count(), 1);
    assert.equal(await panel.locator("xpath=ancestor::aside").getAttribute("data-testid"), "editor-properties-panel");
    assert.equal(await rail.getByRole("spinbutton", { name: "W", exact: true, includeHidden: true }).count(), 0);
    const bounds = await rail.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y >= 0 && bounds.y + bounds.height <= 900,
      `Shared comment rail remains in the viewport at ${width}px: ${JSON.stringify(bounds)}`);
    if (width === 390) {
      assert.equal(await editor.getByTestId("editor-layers-panel").isVisible(), false);
      const close = panel.getByRole("button", { name: "Close comments", exact: true });
      const box = await close.boundingBox();
      assert.ok(box.width >= 48 && box.height >= 48);
      await close.tap();
    } else {
      await panel.getByRole("button", { name: "Close comments", exact: true }).click();
    }
    await panel.waitFor({ state: "hidden" });
    await rail.getByRole("spinbutton", { name: "W", exact: true, includeHidden: true }).waitFor({ state: "attached" });
    assert.deepEqual(await page.evaluate(() => ({ doc: JSON.stringify(window.__vooEditor.getDocument()), ids: window.__vooEditor.getSelectedIds() })), before);
  }
  await page.setViewportSize({ width: 1600, height: 1000 });
  const swap = page.getByTestId("editor-layers-panel").getByRole("button", { name: "Switch between rows and columns", exact: true });
  await swap.click(); await settle();
  const swapped = await rail.boundingBox();
  await page.getByTestId("editor-comments-toggle").click(); await panel.waitFor();
  const swappedComments = await rail.boundingBox();
  assert.ok(Math.abs(swappedComments.x - swapped.x) < 1 && Math.abs(swappedComments.width - swapped.width) < 1,
    "Comments use the inspector's chosen side without covering Layers");
  await panel.getByRole("button", { name: "Close comments", exact: true }).click();
  await rail.getByRole("spinbutton", { name: "W", exact: true }).waitFor();
  await swap.click(); await settle();
  const history = page.getByTestId("editor-history-panel");
  const toggleHistory = () => page.evaluate(() => window.dispatchEvent(new CustomEvent("voo:editor-toggle-history")));
  await toggleHistory(); await history.waitFor();
  await page.getByTestId("editor-comments-toggle").click(); await panel.waitFor();
  assert.equal(await history.count(), 0);
  await panel.getByRole("button", { name: "Close comments", exact: true }).click();
  await history.waitFor();
  await page.getByTestId("editor-comments-toggle").click(); await panel.waitFor();
  await toggleHistory(); await history.waitFor();
  assert.equal(await panel.count(), 0, "History replaces Comments through its common command");
  await toggleHistory(); await history.waitFor({ state: "hidden" });
  // Use the public store action instead of treating portal DOM as editor-owned state.
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().setBrowserDrawerOpen(true);
  });
  await page.getByTestId("page-switcher").waitFor({ state: "detached" });
  assert.equal(await page.getByTestId("editor-comments-toggle").count(), 0);
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().setBrowserDrawerOpen(false);
  });
  await page.getByTestId("editor-comments-toggle").waitFor();
  assert.equal(await page.getByTestId("editor-comments-toggle").count(), 1);
  console.log("Comments share one right-panel slot at 1600/900/390px, restore the inspector and selection, support touch close, respect swapped sides, switch with History and remount one page-row launcher.");
}
