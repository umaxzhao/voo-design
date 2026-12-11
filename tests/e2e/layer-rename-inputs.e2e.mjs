import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const ids = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    return ["Alpha", "Beta"].map((name, i) => {
      const node = e.addRectAt({ x: 60 + i * 80, y: 60 });
      e.updateNode(node.id, { width: 50, height: 50, name });
      return node.id;
    });
  });
  const nameOf = (id) => page.evaluate((nodeId) => window.__vooEditor.getNode(nodeId)?.name ?? null, id);
  const row = (id) => page.locator(`[data-layer-row-id="${id}"]`);
  const rename = async (id, value) => {
    await row(id).locator('button[title*="Rename"], button[title*="重命名"]').first().dblclick();
    const input = page.getByRole("textbox", { name: /rename layer|重命名图层/i }).first();
    await input.fill(value);
    await input.press("Enter");
    await input.waitFor({ state: "detached", timeout: 10000 });
  };

  await rename(ids[0], "   ");
  const empty = await nameOf(ids[0]);
  await page.evaluate(() => window.__vooEditor.undo());
  const emptyUndo = await nameOf(ids[0]);

  await rename(ids[0], "x".repeat(200));
  const long = await nameOf(ids[0]);

  await rename(ids[0], "Beta");
  const duplicate = await nameOf(ids[0]);

  await rename(ids[0], "  Spaced <>&  ");
  const special = await nameOf(ids[0]);
  await page.evaluate(() => window.__vooEditor.undo());
  const specialUndo = await nameOf(ids[0]);

  console.log(JSON.stringify({ empty, emptyUndo, longLength: long?.length, duplicate, special, specialUndo }));
  assert.equal(empty, null, "a blank rename clears the explicit name");
  assert.equal(emptyUndo, "Alpha", "undo restores the previous name");
  assert.equal(long.length, 128, "names are capped at 128 characters");
  assert.equal(duplicate, "Beta", "duplicate names are allowed");
  assert.equal(special, "Spaced <>&", "the name is trimmed but special characters survive");
  assert.equal(specialUndo, "Beta");
});
