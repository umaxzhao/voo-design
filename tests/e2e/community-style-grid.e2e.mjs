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

await withEditorBrowser(
  async ({ page }) => {
    await openStylesGallery(page);
    const cards = page.locator('[data-testid^="community-style-card-"]');
    await cards.first().waitFor();
    assert.ok((await cards.count()) >= 12);
    const testIdAt = (index) => cards.nth(index).getAttribute("data-testid");
    const tabIndexAt = (index) => cards.nth(index).getAttribute("tabindex");
    const expectFocus = async (index) => {
      const testId = await testIdAt(index);
      await page.waitForFunction(
        (id) => document.activeElement?.getAttribute("data-testid") === id,
        testId,
      );
    };
    const expectTabStop = async (index) => {
      assert.equal(await tabIndexAt(index), "0");
      assert.equal(await cards.nth(index).evaluate((el) => el === document.activeElement), true);
    };

    // One roving tab stop, arrows in all directions, Home/End.
    await cards.nth(0).focus();
    assert.equal(await tabIndexAt(0), "0");
    assert.equal(await tabIndexAt(1), "-1");
    await page.keyboard.press("ArrowRight");
    await expectFocus(1);
    assert.equal(await tabIndexAt(1), "0");
    await page.keyboard.press("ArrowDown");
    await expectFocus(3);
    await page.keyboard.press("ArrowLeft");
    await expectFocus(2);
    await page.keyboard.press("ArrowUp");
    await expectFocus(0);
    await page.keyboard.press("End");
    await expectFocus((await cards.count()) - 1);
    await page.keyboard.press("Home");
    await expectFocus(0);

    // Enter opens the focused card; Escape returns focus to it.
    const firstId = await testIdAt(0);
    await page.keyboard.press("Enter");
    const dialog = page.getByTestId("community-style-dialog");
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.waitForFunction(
      (id) => document.activeElement?.getAttribute("data-testid") === id,
      firstId,
    );

    // A card that stays in the filtered list keeps the roving tab stop...
    await page.getByTestId("community-style-card-brass-fretlight").focus();
    await page.getByTestId("community-style-mode-dark").click();
    // ...and filtering never steals focus from the chip the user clicked.
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
      "community-style-mode-dark",
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="community-style-card-brass-fretlight"]')
          ?.getAttribute("tabindex") === "0",
    );
    assert.equal(await page.getByTestId("community-style-card-onyx-chapters").getAttribute("tabindex"), "-1");

    // A card removed by a filter hands the tab stop to the first remaining card.
    await page.getByTestId("community-style-mode-light").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="community-style-card-native"]')
          ?.getAttribute("tabindex") === "0",
    );
    await page.getByTestId("community-style-kind-design-system").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid^="community-style-card-brand-"]')
          ?.getAttribute("tabindex") === "0",
    );
    await page.getByTestId("community-style-kind-design-style").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="community-style-card-native"]')
          ?.getAttribute("tabindex") === "0",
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
  "Community card grid at 390px: arrow/Home/End roving focus, Enter-to-dialog, Escape focus return and filter tab-stop persistence passed.",
);
