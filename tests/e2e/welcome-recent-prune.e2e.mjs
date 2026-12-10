import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const runOnce = async (suffix) => {
    const stamp = Date.now();
    const goneName = `Gone-${suffix}-${stamp}.voo`;
    const keepName = `Keep-${suffix}-${stamp}.voo`;
    const ids = await page.evaluate(async ({ goneName, keepName }) => {
      const { workspaceStorage } = await import("/src/services/workspace_storage.js");
      const { addRecentFile, syncRecentFile } = await import("/src/canvas/store/recent_files.js");
      const bytes = new TextEncoder().encode("{}");
      const gone = await workspaceStorage.writeFileBytes(goneName, bytes);
      const keep = await workspaceStorage.writeFileBytes(keepName, bytes);
      addRecentFile({ name: goneName, category: "web" });
      addRecentFile({ name: keepName, category: "web" });
      syncRecentFile(goneName, { id: gone.id });
      syncRecentFile(keepName, { id: keep.id });
      // Simulate the project file disappearing from disk.
      await workspaceStorage.deletePermanently(gone.id);
      window.dispatchEvent(new CustomEvent("voo:workspace-changed"));
      return { goneId: gone.id, keepId: keep.id };
    }, { goneName, keepName });
    const goneCard = page.getByRole("button", { name: goneName, exact: true }).first();
    const keepCard = page.getByRole("button", { name: keepName, exact: true }).first();
    await goneCard.waitFor({ timeout: 15000 });
    await keepCard.waitFor({ timeout: 15000 });
    await goneCard.click();
    await page.getByText(/no longer available|不可用/).first().waitFor({ timeout: 15000 });
    await goneCard.waitFor({ state: "detached", timeout: 15000 });
    assert.equal(await keepCard.count(), 1, "an unrelated recent item must survive");
    await page.evaluate(async ({ keepName, keepId }) => {
      const { workspaceStorage } = await import("/src/services/workspace_storage.js");
      const { removeRecentFile } = await import("/src/canvas/store/recent_files.js");
      await workspaceStorage.deletePermanently(keepId);
      removeRecentFile(keepName);
      window.dispatchEvent(new CustomEvent("voo:workspace-changed"));
    }, { keepName, keepId: ids.keepId });
    return { goneName, keepName, removed: true, keepSurvived: true };
  };
  const first = await runOnce("one");
  const second = await runOnce("two");
  console.log(JSON.stringify({ first, second }));
}, { openDocument: false });
