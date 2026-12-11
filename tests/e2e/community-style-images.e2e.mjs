import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Real image requests only: Vite serves imported SVG/asset modules with an
// `import` query, and aborting those would break the app instead of an image.
const IMAGE_ROUTE = (url) =>
  /\.(?:webp|png|jpe?g|svg)$/i.test(url.pathname) && !url.searchParams.has("import");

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
    // Only image bytes are throttled, so the app shell still starts quickly.
    await page.route(IMAGE_ROUTE, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    const firstImageRequest = page.waitForRequest((request) => IMAGE_ROUTE(new URL(request.url())));

    await openStylesGallery(page);
    await firstImageRequest;

    const card = page.getByTestId("community-style-card-native");
    await card.waitFor();
    const stage = card.getByTestId("community-style-stage");
    const image = card.locator("img").first();
    await image.waitFor({ state: "attached" });

    // Lazy + async decoding is declared on the card image.
    assert.equal(await image.getAttribute("loading"), "lazy");
    assert.equal(await image.getAttribute("decoding"), "async");

    // The 390px card stays in the viewport and keeps its box while loading.
    const cardBox = await card.boundingBox();
    assert.ok(cardBox.x >= 0 && cardBox.x + cardBox.width <= 390.5, JSON.stringify(cardBox));
    const boxBefore = await stage.boundingBox();
    const placeholder = card.getByTestId("community-cover-placeholder");
    await placeholder.waitFor();
    await placeholder.waitFor({ state: "detached", timeout: 30_000 });
    const boxAfter = await stage.boundingBox();
    assert.deepEqual(boxAfter, boxBefore, "image load must not shift the card");
    assert.ok(
      (await image.evaluate((img) => img.naturalWidth)) > 0,
      "the throttled cover eventually decodes",
    );

    // Failed images fall back: the phone-only card reveals its mockup, and a
    // design-system card keeps the box with a retry overlay.
    await page.unroute(IMAGE_ROUTE);
    await page.route(IMAGE_ROUTE, (route) => route.abort());
    await page.reload();
    await openStylesGallery(page);

    const failedCard = page.getByTestId("community-style-card-native");
    await failedCard.waitFor();
    await page.waitForFunction(() => {
      const card = document.querySelector('[data-testid="community-style-card-native"]');
      return card && card.querySelectorAll("img").length === 0;
    });
    assert.equal(await failedCard.locator("img").count(), 0);

    await page.getByTestId("community-style-kind-design-system").click();
    const brandCard = page.locator('[data-testid^="community-style-card-brand-"]').first();
    await brandCard.waitFor();
    const fallback = brandCard.getByTestId("community-cover-fallback").first();
    await fallback.waitFor();
    assert.equal(await fallback.getByRole("button").getAttribute("aria-label"), "Retry");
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
  "Community card images at 390px: lazy loading, loading placeholder, stable aspect box, and failure fallbacks passed.",
);
