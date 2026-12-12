import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const VIEWPORT = { width: 390, height: 844 };

await withEditorBrowser(
  async ({ page }) => {
    const checks = [];
    await page.evaluate(async () => {
      const { mountCommentsMobileAudit } = await import(
        "/tests/e2e/comments-mobile-harness.jsx"
      );
      window.__commentsMobileAudit = mountCommentsMobileAudit();
    });
    const harness = page.locator("#comments-mobile-audit");
    await harness.getByTestId("editor-comment-pin").first().waitFor();

    const pinA = harness.locator(
      '[data-comment-pin][data-comment-id="mobile-thread-a"]',
    );
    await pinA.focus();
    assert.equal(await pinA.evaluate((el) => el === document.activeElement), true);
    await page.keyboard.press("Enter");
    const thread = page.getByTestId("editor-comment-thread");
    await thread.waitFor();
    assert.match(await thread.textContent(), /First mobile thread/);
    await page.keyboard.press("Escape");
    await thread.waitFor({ state: "hidden" });
    checks.push("Enter on a focused pin opens its thread");

    const pinB = harness.locator(
      '[data-comment-pin][data-comment-id="mobile-thread-b"]',
    );
    await pinB.focus();
    await page.keyboard.press("Space");
    await thread.waitFor();
    assert.match(await thread.textContent(), /Second mobile thread/);
    await page.keyboard.press("Escape");
    await thread.waitFor({ state: "hidden" });
    checks.push("Space on a focused pin opens its thread");

    await page.getByTestId("editor-comments-toggle").focus();
    await page.keyboard.press("Enter");
    const panel = page.getByTestId("editor-comments-panel");
    const modal = page.getByTestId("editor-comments-modal");
    await modal.waitFor();
    await panel.waitFor();
    const box = await modal.boundingBox();
    assert.ok(box, "mobile comments modal has a box");
    assert.ok(box.width >= VIEWPORT.width - 1, `modal width ${box.width}`);
    assert.ok(box.height > VIEWPORT.height * 0.6, `modal height ${box.height}`);
    assert.ok(box.height < VIEWPORT.height * 0.8, `modal height ${box.height}`);
    assert.ok(
      Math.abs(box.y + box.height - VIEWPORT.height) <= 1,
      `modal bottom ${box.y + box.height}`,
    );
    const computed = await modal.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        position: style.position,
        background: style.backgroundColor,
        zIndex: style.zIndex,
      };
    });
    assert.equal(computed.position, "fixed");
    assert.notEqual(computed.background, "rgba(0, 0, 0, 0)");
    assert.equal(computed.zIndex, "30");
    checks.push("the 390px panel is a non-zero, bottom-anchored, fixed 70vh modal");

    await page
      .locator(
        '[data-testid="editor-comments-list"] [data-comment-id="mobile-thread-b"]',
      )
      .click();
    await thread.waitFor();
    assert.match(await thread.textContent(), /Second mobile thread/);
    await page
      .getByRole("button", { name: "Back to comments list", exact: true })
      .click();
    await thread.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("data-comment-id") ===
        "mobile-thread-b",
    );
    checks.push("Back to comments list closes the thread and focuses its row");

    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await modal.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("data-testid") ===
        "editor-comments-toggle",
    );
    checks.push("Escape closes the modal and returns focus to the comments entry");

    await page.evaluate(() => window.__commentsMobileAudit.close());
    console.log(JSON.stringify({ viewport: VIEWPORT, passed: checks }, null, 2));
  },
  { viewport: VIEWPORT, mcpLink: false, openDocument: false },
);
