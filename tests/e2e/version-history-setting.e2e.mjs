import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
await withEditorBrowser(async ({ page }) => {
  const history = page.getByTestId("editor-history-panel");
  const tab = history.getByRole("button", { name: "Versions", exact: true });
  const drawer = page.getByTestId("settings-drawer");
  const toggle = drawer.getByTestId("settings-version-history");
  const openSettings = async () => {
    await page.keyboard.press("Control+,");
    await drawer.waitFor({ state: "visible" });
  };
  const closeSettings = async () => {
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await drawer.waitFor({ state: "hidden" });
  };
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("voo:editor-toggle-history")));
  await history.waitFor();
  assert.equal(await tab.count(), 0);
  assert.equal(await history.getByRole("button", { name: /Undo/ }).count(), 1);
  await openSettings();
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  assert.equal(await drawer.getByTestId("settings-auto-save-drafts").count(), 0);
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-checked"), "true");
  await closeSettings();

  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const engine = window.__vooEditor;
    const rect = { ...createRectNode({ x: 54, y: 32, width: 80, height: 45 }), id: "saved-version-rect" };
    engine.setDoc({ ...engine.getDocument(), nodes: [...engine.getDocument().nodes, rect] });
  });
  await tab.click();
  await history.getByRole("button", { name: /Name current version/ }).click();
  await history.getByRole("textbox").fill("QA checkpoint");
  await history.getByRole("button", { name: "Save version", exact: true }).click();
  await history.getByText("QA checkpoint", { exact: true }).waitFor();

  await openSettings();
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await closeSettings();
  assert.equal(await tab.count(), 0);
  assert.equal(await history.getByRole("button", { name: /Undo/ }).count(), 1);
  await openSettings();
  await toggle.click();
  await closeSettings();
  await tab.waitFor();
  if (!(await history.getByText("QA checkpoint", { exact: true }).isVisible())) await tab.click();
  await history.getByText("QA checkpoint", { exact: true }).waitFor();

  await page.evaluate(() => window.__vooEditor.updateNode("saved-version-rect", { x: 155 }));
  await page.waitForFunction(() => window.__vooEditor?.getNode("saved-version-rect")?.x === 155);
  await history.getByRole("button", { name: "Restore", exact: true }).click();
  await page.waitForFunction(() => window.__vooEditor?.getNode("saved-version-rect")?.x === 54);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("editor-top-bar").waitFor();
  await openSettings();
  assert.equal(await toggle.getAttribute("aria-checked"), "true");
  console.log("PASS default off, toggle, named snapshot save and restore, versions kept while off, persisted preference, Undo retained");
});
