import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(
  async ({ page }) => {
    const failed = [];
    page.on("requestfailed", (request) => {
      if (request.url().includes("community-inspiration")) {
        failed.push(`${request.url()} :: ${request.failure()?.errorText}`);
      }
    });
    await page.getByTestId("welcome-sidebar").getByRole("button", { name: "Community", exact: true }).click();
    const masonry = page.getByTestId("community-templates-masonry");
    await masonry.waitFor();
    // The online catalog arrives after the built-in templates.
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="community-templates-masonry"] img').length >= 20,
    );
    const images = masonry.locator("img");
    // Cards are below the fold and lazy; force them eager so the test checks
    // the actual bytes, not just the presence of an img element.
    await page.evaluate(() =>
      document
        .querySelectorAll('[data-testid="community-templates-masonry"] img')
        .forEach((image) => {
          image.loading = "eager";
        }),
    );
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="community-templates-masonry"] img')].every(
          (image) => image.complete,
        ),
      null,
      { timeout: 30000 },
    );
    const loaded = await images.evaluateAll((elements) =>
      elements.map((image) => ({
        src: image.currentSrc || image.src,
        complete: image.complete,
        width: image.naturalWidth,
      })),
    );
    assert.ok(loaded.length >= 20, `rendered ${loaded.length} previews`);
    assert.deepEqual(loaded.filter((image) => !image.complete || !image.width), []);
    assert.deepEqual(failed, []);
    // The nine built-in templates still have no preview asset; they keep the
    // deterministic aspect placeholder rather than a broken image.
    const fallback = masonry.locator("div.w-full.bg-neutral-900");
    assert.equal(await fallback.count(), 9);
    // Only Inspiration consumes the API image templates; the other tabs keep
    // their own catalogs instead of leaking design items.
    const apiPreview =
      'img[src*="/v1/template-images/"], img[src*="/editor/community-inspiration/"]';
    assert.equal(await masonry.locator(apiPreview).count(), 24);
    for (const tab of ["styles", "skills", "prompts", "discussions"]) {
      await page.getByTestId(`community-tab-${tab}`).click();
      await page.waitForTimeout(1200);
      assert.equal(
        await page.locator(apiPreview).count(),
        0,
        `${tab} must not render inspiration images`,
      );
    }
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
  "Community inspiration: 24 API templates now render loaded preview images (9 built-in fallbacks), with no failed preview requests.",
);
