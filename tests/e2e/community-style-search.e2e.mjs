import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

async function openStylesGallery(page) {
  const sidebar = page.getByTestId("welcome-sidebar");
  await sidebar.waitFor({ state: "attached" });
  const sidebarToggle = page.getByTestId("welcome-sidebar-toggle");
  if (await sidebarToggle.isVisible().catch(() => false)) await sidebarToggle.click();
  await sidebar.getByRole("button", { name: "Community", exact: true }).click();
  await page.getByTestId("community-tab-styles").click();
  await page.getByTestId("community-styles-gallery").waitFor();
}

async function expectCount(page, text) {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('[data-testid="community-styles-count"]')?.textContent.trim() ===
      expected,
    text,
  );
}

await withEditorBrowser(
  async ({ page }) => {
    await openStylesGallery(page);
    const search = page.getByTestId("community-search-input");
    const count = page.getByTestId("community-styles-count");
    assert.equal(await search.getAttribute("aria-label"), "Search design styles…");
    assert.equal(await count.getAttribute("role"), "status");
    assert.equal(await count.getAttribute("aria-live"), "polite");

    // Typing debounces into the catalog and the count is announced politely.
    await search.focus();
    await search.pressSequentially("Figma", { delay: 20 });
    await expectCount(page, "1 / 629");

    // Escape clears the input and the pending debounce.
    await page.keyboard.press("Escape");
    assert.equal(await search.inputValue(), "");
    await expectCount(page, "629 / 629");

    // Search and the kind filter combine in both directions.
    await search.pressSequentially("Figma", { delay: 20 });
    await expectCount(page, "1 / 629");
    await page.getByTestId("community-style-kind-design-style").click({ noWaitAfter: true });
    const empty = page.getByTestId("community-styles-empty");
    await empty.waitFor();
    assert.match(await empty.innerText(), /No design styles match these filters\./);
    await page.getByTestId("community-style-kind-design-system").click({ noWaitAfter: true });
    await page.getByTestId("community-style-card-brand-figma").waitFor();
    await expectCount(page, "1 / 629");

    // Keyboard flow: Escape from the input, then Tab returns to the page.
    await page.getByTestId("community-style-kind-all").click({ noWaitAfter: true });
    await expectCount(page, "1 / 629");
    await search.focus();
    await page.keyboard.press("Escape");
    await expectCount(page, "629 / 629");
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
      "community-new-post",
    );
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
  "Community search at 390px: labelled input, polite count, debounce, Escape clear, kind combination, empty state and Tab flow passed.",
);
