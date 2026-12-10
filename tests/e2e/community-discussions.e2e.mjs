import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const AXE_CDN = "https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js";

async function openDiscussions(page) {
  const sidebar = page.getByTestId("welcome-sidebar");
  await sidebar.waitFor({ state: "attached" });
  const sidebarToggle = page.getByTestId("welcome-sidebar-toggle");
  if (await sidebarToggle.isVisible().catch(() => false)) await sidebarToggle.click();
  await sidebar.getByRole("button", { name: "Community", exact: true }).click();
  await page.getByTestId("community-tab-discussions").click();
  await page.getByTestId("community-discussions-bbs").waitFor();
}

async function runAxe(page, selector) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) {
    const response = await fetch(AXE_CDN);
    assert.equal(response.ok, true, `axe-core fetch failed: ${response.status}`);
    await page.addScriptTag({ content: await response.text() });
  }
  return page.evaluate(async (target) => {
    const results = await window.axe.run(document.querySelector(target), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }));
  }, selector);
}

const expectNoOverflow = (page, selector) =>
  page.evaluate((target) => {
    const element = document.querySelector(target);
    return {
      element: element.scrollWidth - element.clientWidth,
      document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, selector);

await withEditorBrowser(
  async ({ page }) => {
    await openDiscussions(page);
    assert.deepEqual(await expectNoOverflow(page, '[data-testid="community-discussions-bbs"]'), {
      element: 0,
      document: 0,
    });
    assert.deepEqual(await runAxe(page, '[data-testid="community-discussions-bbs"]'), []);

    // Sort persists in the URL like the gallery's filters.
    const latest = page.getByTestId("bbs-sort-latest");
    const hot = page.getByTestId("bbs-sort-hot");
    assert.equal(await latest.getAttribute("aria-pressed"), "true");
    assert.equal(new URL(page.url()).searchParams.has("discussionSort"), false);
    await hot.click({ noWaitAfter: true });
    await page.waitForURL(/[?&]discussionSort=hot/);
    assert.equal(await hot.getAttribute("aria-pressed"), "true");
    await page.reload();
    await openDiscussions(page);
    await page.getByTestId("bbs-sort-hot").waitFor();
    assert.equal(await page.getByTestId("bbs-sort-hot").getAttribute("aria-pressed"), "true");
    await page.getByTestId("bbs-sort-latest").click({ noWaitAfter: true });
    await page.waitForURL((url) => !url.search.includes("discussionSort"));

    // Roving keyboard order across the thread list.
    const rows = page.getByTestId("bbs-thread-open");
    await rows.first().waitFor();
    const rowCount = await rows.count();
    assert.ok(rowCount > 2);
    const rowId = (index) => rows.nth(index).getAttribute("data-thread-id");
    const expectFocused = async (index) => {
      const id = await rowId(index);
      await page.waitForFunction(
        (threadId) => document.activeElement?.getAttribute("data-thread-id") === threadId,
        id,
      );
    };
    await rows.nth(0).focus();
    await page.keyboard.press("ArrowDown");
    await expectFocused(1);
    await page.keyboard.press("End");
    await expectFocused(rowCount - 1);
    await page.keyboard.press("Home");
    await expectFocused(0);

    // Enter opens the thread, the back button gets focus, and going back
    // restores focus to the originating row.
    const firstThreadId = await rowId(0);
    await page.keyboard.press("Enter");
    const detail = page.getByTestId("bbs-thread-detail");
    await detail.waitFor();
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "bbs-back-btn",
    );
    assert.deepEqual(await expectNoOverflow(page, '[data-testid="bbs-thread-detail"]'), {
      element: 0,
      document: 0,
    });
    assert.deepEqual(await runAxe(page, '[data-testid="bbs-thread-detail"]'), []);
    await page.keyboard.press("Enter");
    await detail.waitFor({ state: "detached" });
    await page.waitForFunction(
      (threadId) =>
        document.activeElement?.getAttribute("data-thread-id") === threadId,
      firstThreadId,
    );

    // Reply composer state machine with a controlled failing/succeeding submit.
    await page.evaluate(async () => {
      const { mountDiscussionReplyHarness } = await import(
        "/tests/e2e/community-discussions-reply-harness.jsx"
      );
      window.__bbsReplyHarness = mountDiscussionReplyHarness();
    });
    const harness = page.locator("#bbs-reply-harness");
    // The user-post delete icon is the audited neutral-500 spot: axe on the
    // list plus the resolved colour proves the contrast fix.
    const postDelete = harness.getByRole("button", { name: "Delete post" });
    await postDelete.waitFor();
    assert.equal(
      await postDelete.evaluate((element) => getComputedStyle(element).color),
      "rgb(163, 163, 163)",
    );
    assert.deepEqual(
      await runAxe(page, '#bbs-reply-harness [data-testid="community-discussions-bbs"]'),
      [],
    );
    await harness
      .locator('[data-testid="bbs-thread-open"][data-thread-id="bbs-welcome-voo"]')
      .click();
    await harness.getByTestId("bbs-thread-detail").waitFor();
    const replyInput = harness.getByTestId("bbs-reply-input");
    const replySubmit = harness.getByTestId("bbs-reply-submit");
    assert.equal(await replyInput.evaluate((element) => element.tagName), "TEXTAREA");
    assert.equal(await replyInput.getAttribute("aria-label"), "Write a reply…");
    await replyInput.fill("Hello reply");
    await replyInput.press("Control+Enter");
    await page.waitForFunction(
      () =>
        document
          .querySelector('#bbs-reply-harness [data-testid="bbs-reply-submit"]')
          ?.getAttribute("aria-busy") === "true",
    );
    assert.equal(await replySubmit.isDisabled(), true);
    const replyError = harness.getByTestId("bbs-reply-error");
    await replyError.waitFor();
    assert.match(await replyError.innerText(), /Network unavailable/);
    assert.equal(await replyInput.inputValue(), "Hello reply");
    await harness.getByTestId("bbs-reply-retry").click();
    await page.waitForFunction(
      () =>
        document.querySelector('#bbs-reply-harness [data-testid="bbs-reply-input"]')
          ?.value === "",
    );
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("data-testid") === "bbs-reply-input",
    );
    assert.equal(await page.evaluate(() => window.__bbsReplyHarness.state.addAttempts), 2);
    assert.deepEqual(
      await runAxe(page, '#bbs-reply-harness [data-testid="bbs-thread-detail"]'),
      [],
    );
    // Deleting a reply asks first, can be cancelled with Escape, and keeps the
    // error visible with a retry on failure.
    const deleteButton = harness.getByTestId("bbs-reply-delete-reply-existing");
    await deleteButton.click();
    const confirmRow = harness.getByTestId("bbs-reply-delete-confirm-row");
    await confirmRow.waitFor();
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "bbs-reply-delete-cancel",
    );
    await page.keyboard.press("Escape");
    await confirmRow.waitFor({ state: "detached" });
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("data-testid") ===
        "bbs-reply-delete-reply-existing",
    );
    await deleteButton.click();
    await harness.getByTestId("bbs-reply-delete-confirm").click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '#bbs-reply-harness [data-testid="bbs-reply-delete-confirm"]',
        )?.disabled === true,
    );
    const deleteError = harness.getByTestId("bbs-reply-delete-error");
    await deleteError.waitFor();
    assert.match(await deleteError.innerText(), /Delete failed/);
    assert.deepEqual(
      await runAxe(page, '#bbs-reply-harness [data-testid="bbs-thread-detail"]'),
      [],
    );
    await harness.getByTestId("bbs-reply-delete-confirm").click();
    await page.waitForFunction(
      () =>
        !document.querySelector(
          '#bbs-reply-harness [data-testid="bbs-reply-delete-reply-existing"]',
        ),
    );
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "bbs-reply-input",
    );
    assert.equal(await page.evaluate(() => window.__bbsReplyHarness.state.deleteAttempts), 2);
    await page.evaluate(() => window.__bbsReplyHarness.close());
  },
  {
    openDocument: false,
    mcpLink: false,
    viewport: { width: 390, height: 844 },
    preparePage: (page) =>
      page.addInitScript(() => {
        localStorage.setItem("ciw.locale", "en");
      }),
  },
);
console.log(
  "Community discussions at 390px: URL sort persistence, roving thread keyboard order, detail focus return, reply busy/error/retry/focus, delete confirm/cancel/error, post-delete contrast, overflow and axe passed.",
);
