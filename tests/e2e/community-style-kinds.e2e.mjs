import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const kindChip = (page, id) => page.getByTestId(`community-style-kind-${id}`);
const stylesCount = (page) => page.getByTestId("community-styles-count");

/** The gallery lives behind Community -> Styles; the URL keeps the kind filter. */
async function openStylesGallery(page) {
  await page
    .getByTestId("welcome-sidebar")
    .getByRole("button", { name: "Community", exact: true })
    .click();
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

async function expectPressed(page, id) {
  await page.waitForFunction(
    (testId) =>
      document
        .querySelector(`[data-testid="community-style-kind-${testId}"]`)
        ?.getAttribute("aria-pressed") === "true",
    id,
  );
  for (const other of ["all", "design-style", "design-system"].filter((kind) => kind !== id)) {
    assert.equal(
      await kindChip(page, other).getAttribute("aria-pressed"),
      "false",
      `${other} stays unpressed while ${id} is selected`,
    );
  }
}

async function expectFocused(page, id) {
  await page.waitForFunction(
    (testId) =>
      document.activeElement?.getAttribute("data-testid") === `community-style-kind-${testId}`,
    id,
  );
}

await withEditorBrowser(
  async ({ page }) => {
    await openStylesGallery(page);

    // Chip labels and the live result count agree with the catalog.
    assert.equal(await kindChip(page, "all").innerText(), "All types (629)");
    assert.equal(await kindChip(page, "design-style").innerText(), "Styles (329)");
    assert.equal(await kindChip(page, "design-system").innerText(), "Design systems (300)");
    await expectCount(page, "629 / 629");

    // Clicking each chip filters and writes the URL query.
    await kindChip(page, "design-style").click();
    await expectPressed(page, "design-style");
    await expectCount(page, "329 / 629");
    await page.waitForURL(/[?&]styleKind=design-style/);

    // The first filtered card still opens its detail dialog.
    const firstCard = page.locator('[data-testid^="community-style-card-"]').first();
    const firstCardId = await firstCard.getAttribute("data-testid");
    assert.ok(firstCardId, "a filtered card is rendered");
    await firstCard.click();
    const dialog = page.getByTestId("community-style-dialog");
    await dialog.waitFor();
    assert.equal(await dialog.isVisible(), true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });

    await kindChip(page, "design-system").click();
    await expectPressed(page, "design-system");
    await expectCount(page, "300 / 629");
    await page.waitForURL(/[?&]styleKind=design-system/);

    // A reload keeps the kind filter (the gallery is reopened through the UI).
    await page.reload();
    await openStylesGallery(page);
    await expectPressed(page, "design-system");
    await expectCount(page, "300 / 629");

    // Arrow keys move selection and focus, wrapping at both ends.
    await kindChip(page, "all").click();
    await expectCount(page, "629 / 629");
    await kindChip(page, "all").focus();
    await page.keyboard.press("ArrowRight");
    await expectPressed(page, "design-style");
    await expectFocused(page, "design-style");
    await expectCount(page, "329 / 629");
    await page.keyboard.press("ArrowRight");
    await expectPressed(page, "design-system");
    await expectFocused(page, "design-system");
    await page.keyboard.press("ArrowRight");
    await expectPressed(page, "all");
    await expectFocused(page, "all");
    await page.keyboard.press("ArrowLeft");
    await expectPressed(page, "design-system");
    await expectFocused(page, "design-system");
    await page.keyboard.press("Home");
    await expectPressed(page, "all");
    await expectFocused(page, "all");
    await page.keyboard.press("End");
    await expectPressed(page, "design-system");
    await expectFocused(page, "design-system");

    // "All" clears the query parameter again.
    await kindChip(page, "all").click();
    await expectCount(page, "629 / 629");
    await page.waitForURL((url) => !url.search.includes("styleKind"));
  },
  {
    openDocument: false,
    mcpLink: false,
    preparePage: (page) =>
      page.addInitScript(() => {
        localStorage.setItem("ciw.locale", "en");
      }),
  },
);
console.log(
  "Community kind chips: counts, URL query, reload persistence, arrow-key selection and first-card dialog passed.",
);
