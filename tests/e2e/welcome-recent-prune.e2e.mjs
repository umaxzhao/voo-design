import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
await withEditorBrowser(async ({ page }) => {
  const runOnce = async (suffix) => {
    const name = `Stale-${suffix}-${Date.now()}.voo`;
    await page.evaluate(async ({ name }) => {
      const { addRecentFile } = await import("/src/canvas/store/recent_files.js");
      addRecentFile({ name, category: "web" });
      window.dispatchEvent(new CustomEvent("voo:workspace-changed"));
    }, { name });
    const card = page.getByRole("button", { name, exact: true }).first();
    await card.waitFor({ timeout: 15000 });
    await card.click();
    await page.getByText(/no longer available|不可用/).first().waitFor({ timeout: 15000 });
    await card.waitFor({ state: "detached", timeout: 15000 });
    return { name, removed: true };
  };
  const first = await runOnce("one");
  const second = await runOnce("two");
  assert.equal(first.removed, true);
  assert.equal(second.removed, true);
  console.log(JSON.stringify({ first, second }));
}, { openDocument: false });
