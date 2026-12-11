// Real-browser accessibility of the multi-draft recovery dialog: labelled
// dialog, focus on the first action, Escape closes without clearing drafts,
// named entries and a confirming discard.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(
  async ({ page }) => {
    await page.evaluate(async () => {
      const { saveCrashDraft } = await import(
        "/src/shared/crash_recovery.js"
      );
      await saveCrashDraft(
        "e2e-page-1",
        { version: 2, width: 300, height: 200, nodes: [{ id: "e2e-old", text: "old" }] },
        { savedAt: Date.parse("2026-01-01T10:00:00Z"), label: "Project One/old-page.voo" },
      );
      await saveCrashDraft(
        "e2e-page-2",
        { version: 2, width: 300, height: 200, nodes: [{ id: "e2e-new", text: "new" }] },
        { savedAt: Date.parse("2026-01-02T10:00:00Z"), label: "Project Two/new-page.voo" },
      );
    });
    await page.reload({ waitUntil: "domcontentloaded" });

    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute("aria-modal"), "true");
    const labelledBy = await dialog.getAttribute("aria-labelledby");
    const describedBy = await dialog.getAttribute("aria-describedby");
    assert.ok(labelledBy && describedBy);
    assert.equal(await page.locator(`#${labelledBy}`).count(), 1);
    assert.equal(await page.locator(`#${describedBy}`).count(), 1);

    const groups = page.locator('[role="group"][aria-label]');
    await groups.first().waitFor();
    const names = await groups.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("aria-label")),
    );
    assert.equal(names.length, 2);
    assert.match(names[0], /Project Two\/new-page\.voo/);
    assert.match(names[0], /2026-01-02 10:00:00 UTC/);
    assert.match(names[1], /Project One\/old-page\.voo/);
    assert.match(names[1], /2026-01-01 10:00:00 UTC/);

    // Focus lands on the first entry's primary action.
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-action") === "restore",
    );

    // Declining the discard confirmation keeps both drafts.
    let discardMessage = "";
    page.once("dialog", async (nativeDialog) => {
      discardMessage = nativeDialog.message();
      await nativeDialog.dismiss();
    });
    await groups.first().locator('[data-action="discard"]').click();
    await page.waitForTimeout(100);
    assert.match(discardMessage, /cannot be recovered/i);
    assert.equal(await groups.count(), 2);

    // Accepting it removes exactly that draft.
    page.once("dialog", (nativeDialog) => nativeDialog.accept());
    await groups.first().locator('[data-action="discard"]').click();
    await page.waitForFunction(
      () => document.querySelectorAll('[role="group"][aria-label]').length === 1,
    );
    const remaining = await page.evaluate(async () => {
      const { listCrashDrafts } = await import("/src/shared/crash_recovery.js");
      return (await listCrashDrafts()).map((item) => item.id);
    });
    assert.deepEqual(remaining, ["e2e-page-1"]);

    // Escape closes the dialog but leaves the remaining draft stored.
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    const afterEscape = await page.evaluate(async () => {
      const { listCrashDrafts } = await import("/src/shared/crash_recovery.js");
      return (await listCrashDrafts()).map((item) => item.id);
    });
    assert.deepEqual(afterEscape, ["e2e-page-1"]);
  },
  { openDocument: false, mcpLink: false },
);
console.log("Crash recovery dialog accessibility passed.");
