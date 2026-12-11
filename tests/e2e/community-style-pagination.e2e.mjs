import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const CARD = '[data-testid^="community-style-card-"]';

async function openStylesGallery(page) {
  const sidebar = page.getByTestId("welcome-sidebar");
  await sidebar.waitFor({ state: "attached" });
  const sidebarToggle = page.getByTestId("welcome-sidebar-toggle");
  if (await sidebarToggle.isVisible().catch(() => false)) await sidebarToggle.click();
  await sidebar.getByRole("button", { name: "Community", exact: true }).click();
  await page.getByTestId("community-tab-styles").click();
  await page.getByTestId("community-styles-gallery").waitFor();
}

await withEditorBrowser(
  async ({ page }) => {
    await openStylesGallery(page);
    const cards = page.locator(CARD);
    const search = page.getByTestId("community-search-input");
    const kindSystem = page.getByTestId("community-style-kind-design-system");
    const kindAll = page.getByTestId("community-style-kind-all");
    const sortName = page.getByTestId("community-style-sort-name-asc");
    const sortNewest = page.getByTestId("community-style-sort-newest");

    // Activate search + kind + sort together, then extend the list.
    await search.fill("a");
    await kindSystem.click({ noWaitAfter: true });
    await sortName.click({ noWaitAfter: true });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="community-styles-count"]')?.textContent.trim() ===
        "300 / 629",
    );
    const loadMore = page.getByTestId("community-styles-load-more");
    await loadMore.waitFor();
    const firstPageIds = await cards.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-testid")),
    );
    assert.equal(firstPageIds.length, 24);

    await loadMore.click({ noWaitAfter: true });
    await page.waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 48,
      CARD,
    );
    const allIds = await cards.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-testid")),
    );
    // The first page is untouched, nothing repeats, and the order is stable
    // across the page boundary.
    assert.deepEqual(allIds.slice(0, 24), firstPageIds);
    assert.equal(new Set(allIds).size, 48);
    const titleAt = (index) =>
      cards.nth(index).locator("xpath=..").locator("span.truncate").first().innerText();
    assert.ok(
      new Intl.Collator("en", { sensitivity: "base", numeric: true }).compare(
        await titleAt(23),
        await titleAt(24),
      ) <= 0,
      "Name A-Z order continues across the page boundary",
    );
    // The active filters survived load-more.
    assert.equal(await search.inputValue(), "a");
    assert.equal(await kindSystem.getAttribute("aria-pressed"), "true");
    assert.equal(await sortName.getAttribute("aria-pressed"), "true");

    // Empty state: Clear filters resets search, kind and sort.
    await search.fill("Figma");
    await page.getByTestId("community-style-kind-design-style").click({ noWaitAfter: true });
    const empty = page.getByTestId("community-styles-empty");
    await empty.waitFor();
    await page.getByTestId("community-styles-clear-filters").click({ noWaitAfter: true });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="community-styles-count"]')?.textContent.trim() ===
        "629 / 629",
    );
    assert.equal(await search.inputValue(), "");
    assert.equal(await kindAll.getAttribute("aria-pressed"), "true");
    assert.equal(await sortNewest.getAttribute("aria-pressed"), "true");
    const url = new URL(page.url());
    assert.equal(url.searchParams.has("styleKind"), false);
    assert.equal(url.searchParams.has("styleSort"), false);
    assert.equal(await cards.count(), 24);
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
  "Community pagination at 390px: search + kind + sort survive load-more with stable unique order, and Clear filters resets the empty state.",
);
