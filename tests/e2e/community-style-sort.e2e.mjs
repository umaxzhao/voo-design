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
    await cards.first().waitFor();
    const newest = page.getByTestId("community-style-sort-newest");
    const nameAsc = page.getByTestId("community-style-sort-name-asc");

    // Newest is the default and keeps the catalog order.
    assert.equal(await newest.getAttribute("aria-pressed"), "true");
    assert.equal(await cards.first().getAttribute("data-testid"), "community-style-card-native");
    assert.equal(new URL(page.url()).searchParams.has("styleSort"), false);

    // Name A-Z reorders the cards and is written to the URL.
    await nameAsc.click();
    await page.waitForURL(/[?&]styleSort=name-asc/);
    assert.equal(await nameAsc.getAttribute("aria-pressed"), "true");
    // The title span is a sibling of the card button inside the article.
    const titleAt = (index) =>
      cards.nth(index).locator("xpath=..").locator("span.truncate").first().innerText();
    const firstTwo = [await titleAt(0), await titleAt(1)];
    assert.ok(
      new Intl.Collator("en", { sensitivity: "base", numeric: true }).compare(
        firstTwo[0],
        firstTwo[1],
      ) <= 0,
      `first two titles are sorted: ${firstTwo.join(" / ")}`,
    );

    // Keyboard navigation keeps working on the sorted grid.
    await cards.first().focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      () => {
        const all = [...document.querySelectorAll('[data-testid^="community-style-card-"]')];
        return all[1] && document.activeElement === all[1];
      },
    );

    // A reload restores the sort from the URL.
    await page.reload();
    await openStylesGallery(page);
    await page.getByTestId("community-style-sort-name-asc").waitFor();
    assert.equal(
      await page.getByTestId("community-style-sort-name-asc").getAttribute("aria-pressed"),
      "true",
    );

    // Choosing Newest removes the parameter again.
    await page.getByTestId("community-style-sort-newest").click();
    await page.waitForURL((url) => !url.search.includes("styleSort"));
    assert.equal(await page.locator(CARD).first().getAttribute("data-testid"), "community-style-card-native");

    // Kind counts follow the current search: Figma is a design system only.
    await page.getByTestId("community-search-input").fill("Figma");
    await page.waitForFunction(() => {
      const count = (kind) =>
        document
          .querySelector(`[data-testid="community-style-kind-${kind}"]`)
          ?.getAttribute("data-count");
      return count("all") === "1" && count("design-style") === "0" && count("design-system") === "1";
    });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="community-styles-count"]')?.textContent.trim() ===
        "1 / 629",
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
  "Community gallery sort at 390px: Newest default, Name A-Z ordering, URL persistence, keyboard navigation and search-aware kind counts passed.",
);
