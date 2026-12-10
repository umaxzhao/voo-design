import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const nodeId = await page.evaluate(() => {
    const e = window.__vooEditor;
    const node = e.addRectAt({ x: 30, y: 30 });
    e.updateNode(node.id, { width: 40, height: 40 });
    return node.id;
  });
  const editingBefore = await page.evaluate(async () => (await import("/src/store/design_store.js")).useDesignStore.getState().editingNodeId);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("voo:editor-close")));
  const dialog = page.getByRole("dialog").first();
  await dialog.waitFor({ timeout: 10000 });
  const buttons = dialog.getByRole("button");
  const labels = await buttons.allTextContents();
  // Keep editing leaves the editor and the layer untouched.
  await buttons.nth(2).click();
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  const keptNode = await page.evaluate((id) => Boolean(window.__vooEditor?.getNode(id)), nodeId);
  const editingAfterKeep = await page.evaluate(async () => (await import("/src/store/design_store.js")).useDesignStore.getState().editingNodeId);
  // Closing again and discarding removes the editor.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("voo:editor-close")));
  await page.getByRole("dialog").first().waitFor({ timeout: 10000 });
  await page.getByRole("dialog").first().getByRole("button").nth(1).click();
  await page.getByRole("dialog").first().waitFor({ state: "detached", timeout: 10000 });
  const editingAfterDiscard = await page.evaluate(async () => (await import("/src/store/design_store.js")).useDesignStore.getState().editingNodeId);
  console.log(JSON.stringify({ labels, keptNode, editingBefore, editingAfterKeep, editingAfterDiscard }));
  assert.equal(keptNode, true);
  assert.equal(editingAfterKeep, editingBefore, "Keep editing leaves the session open");

});
