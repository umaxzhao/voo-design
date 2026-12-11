import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  page.on("download", (download) => download.cancel().catch(() => {}));
  const openPrompt = async () => {
    await page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      useDesignStore.setState({ welcomeOpen: false, isDirty: true });
      window.dispatchEvent(new CustomEvent("voo:editor-close"));
    });
    const dialog = page.getByRole("dialog").first();
    await dialog.waitFor({ timeout: 10000 });
    return dialog;
  };
  const state = () => page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const s = useDesignStore.getState();
    return { isDirty: s.isDirty, welcomeOpen: s.welcomeOpen, editingNodeId: s.editingNodeId };
  });

  const nodeId = await page.evaluate(() => {
    const e = window.__vooEditor;
    const node = e.addRectAt({ x: 30, y: 30 });
    e.updateNode(node.id, { width: 40, height: 40 });
    return node.id;
  });
  const initial = await state();

  // Save and exit runs the real save/apply path.
  let dialog = await openPrompt();
  await dialog.getByRole("button").nth(0).click();
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    window.__vooGetIsDirty = () => useDesignStore.getState().isDirty;
  });
  await page.waitForFunction(() => window.__vooGetIsDirty?.() === false, null, { timeout: 15000 });
  const afterSave = await state();

  // Keep editing leaves the session and the layer alone.
  dialog = await openPrompt();
  await dialog.getByRole("button").nth(2).click();
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  const keptNode = await page.evaluate((id) => Boolean(window.__vooEditor?.getNode(id)), nodeId);
  const afterKeep = await state();

  // Discard dismisses the prompt; the open document session is kept (pinned).
  dialog = await openPrompt();
  await dialog.getByRole("button").nth(1).click();
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  const afterDiscard = await state();

  console.log(JSON.stringify({ initial, afterSave, keptNode, afterKeep, afterDiscard }));
  assert.equal(afterSave.isDirty, false, "Save and exit applies the edits");
  assert.equal(keptNode, true);
  assert.equal(afterKeep.editingNodeId, initial.editingNodeId, "Keep editing leaves the session open");
  assert.equal(afterDiscard.editingNodeId, initial.editingNodeId, "Discard keeps the open document session");
  assert.equal(afterDiscard.welcomeOpen, true, "Discard returns to the welcome surface");
});
