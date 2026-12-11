import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const IMAGE_ROUTE = (url) =>
  /\.(?:webp|png|jpe?g|svg)$/i.test(url.pathname) && !url.searchParams.has("import");

const round = (value) => Math.round(value);

await withEditorBrowser(
  async ({ page }) => {
    const timings = {};
    const now = () => page.evaluate(() => performance.now());
    const afterPaint = () =>
      page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()))),
          ),
      );
    const countText = (text) =>
      page.waitForFunction(
        (expected) =>
          document.querySelector('[data-testid="community-styles-count"]')?.textContent.trim() ===
          expected,
        text,
      );
    const cards = page.locator('[data-testid^="community-style-card-"]');

    const sidebar = page.getByTestId("welcome-sidebar");
    await sidebar.waitFor({ state: "attached" });
    await sidebar.getByRole("button", { name: "Community", exact: true }).click();
    await page.getByTestId("community-templates").waitFor();

    // First paint of the gallery: count and first card committed and painted.
    let start = await now();
    await page.getByTestId("community-tab-styles").click();
    await page.getByTestId("community-styles-count").waitFor();
    await cards.first().waitFor();
    timings.firstPaint = round((await afterPaint()) - start);
    // Pagination is the existing guard: only one page is mounted.
    assert.ok((await cards.count()) <= 24, `mounted ${await cards.count()} cards`);
    await page.getByTestId("community-styles-load-more").waitFor();

    for (const [kind, expected] of [
      ["design-system", "300 / 629"],
      ["design-style", "329 / 629"],
      ["all", "629 / 629"],
    ]) {
      start = await now();
      await page.getByTestId(`community-style-kind-${kind}`).click({ noWaitAfter: true });
      await countText(expected);
      await cards.first().waitFor();
      timings[`filter:${kind}`] = round((await afterPaint()) - start);
    }

    // Search includes its 150ms debounce before the filtered page paints.
    const search = page.getByTestId("community-search-input");
    start = await now();
    await search.fill("Figma");
    await countText("1 / 629");
    await page.getByTestId("community-style-card-brand-figma").waitFor();
    timings.search = round((await afterPaint()) - start);
    await search.focus();
    await page.keyboard.press("Escape");
    await countText("629 / 629");

    // What mounting all 629 cards would cost; images are aborted so this is
    // the React/DOM cost that pagination keeps off the first paint.
    await page.route(IMAGE_ROUTE, (route) => route.abort());
    start = await now();
    let guard = 0;
    while (
      (await page.getByTestId("community-styles-load-more").isVisible().catch(() => false)) &&
      guard++ < 40
    ) {
      const before = await cards.count();
      await page.getByTestId("community-styles-load-more").click({ noWaitAfter: true });
      await page.waitForFunction(
        (previous) =>
          document.querySelectorAll('[data-testid^="community-style-card-"]').length > previous,
        before,
      );
    }
    timings.loadAll629 = round((await afterPaint()) - start);
    assert.equal(await cards.count(), 629);

    // Budgets are deliberately loose: they catch a page-size regression, not
    // machine noise. Mounting all 629 at once would blow the first-paint budget.
    assert.ok(timings.firstPaint < 1500, `first paint ${timings.firstPaint}ms`);
    for (const kind of ["design-system", "design-style", "all"]) {
      assert.ok(timings[`filter:${kind}`] < 750, `filter ${kind} ${timings[`filter:${kind}`]}ms`);
    }
    assert.ok(timings.search < 1000, `search ${timings.search}ms`);
    assert.ok(timings.loadAll629 < 10000, `all cards ${timings.loadAll629}ms`);
    assert.ok(
      timings.loadAll629 > timings.firstPaint * 5,
      "pagination keeps first paint far below a full mount",
    );
    console.log(`Community gallery timings (ms): ${JSON.stringify(timings)}`);
  },
  {
    openDocument: false,
    mcpLink: false,
    viewport: { width: 1440, height: 1000 },
    preparePage: (page) =>
      page.addInitScript(() => {
        localStorage.setItem("ciw.locale", "en");
      }),
  },
);
console.log(
  "Community gallery performance: first paint, every kind filter, debounced search and the 629-card mount cost measured within budget.",
);
