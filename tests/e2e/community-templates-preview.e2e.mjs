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
    assert.equal(await page.getByTestId("community-styles-gallery").count(), 0);
    await masonry.getByTestId("community-style-card-native").waitFor();
    await masonry.getByTestId("use-template").first().waitFor();
    const ids = await masonry.locator("article").evaluateAll(cards => cards.map(card => card.dataset.templateId));
    assert.equal(ids.filter(id => id.startsWith("ui:")).length, 24);
    assert.ok(!ids[0].startsWith("ui:") && ids[1].startsWith("ui:") && !ids[2].startsWith("ui:"));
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
    assert.equal(await masonry.locator("article:not(:has(button img))").count(), 0);
    assert.doesNotMatch(await masonry.innerText(), /\d+ × \d+ px/);
    assert.equal(await page.getByTestId("community-tab-prompts").count(), 0);
    // Only Inspiration consumes the API image templates; the other tabs keep
    // their own catalogs instead of leaking design items.
    const apiPreview =
      'img[src*="/v1/template-images/"], img[src*="/editor/community-inspiration/"]';
    assert.equal(await masonry.locator(apiPreview).count(), 24);
    await masonry.locator('[data-template-id="ui:native"]').getByTestId("template-save-trigger").click();
    await page.getByTestId("community-sort-saved").click();
    assert.equal(await masonry.locator("article").count(), 1);
    await page.getByTestId("community-sort-popular").click();
    await page.getByTestId("community-styles-load-more").click();
    assert.equal(await masonry.locator('[data-template-id^="ui:"]').count(), 48);
    await page.getByTestId("community-ui-inspiration").click();
    assert.equal(await page.getByTestId("community-styles-count").innerText(), "351 / 351");
    await page.getByTestId("community-ui-inspiration").locator("..").getByRole("button").first().click();
    await masonry.getByTestId("use-template").first().click();
    const composer = page.locator(".prompt-composer textarea");
    await composer.waitFor();
    assert.ok((await composer.inputValue()).trim().length > 0);
    await page.getByTestId("welcome-sidebar").getByRole("button", { name: "Community", exact: true }).click();
    for (const tab of ["styles", "skills", "discussions"]) {
      await page.getByTestId(`community-tab-${tab}`).click();
      await page.waitForTimeout(1200);
      if (tab === "skills") {
        const skills = page.getByTestId("community-skill-card");
        const count = await skills.count();
        assert.ok(count > 0);
        assert.equal(await page.getByTestId("community-skill-icon").count(), count);
        assert.equal(await page.getByTestId("community-author-avatar").count(), 0);
      }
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
  "Community inspiration, template prompt handoff, and Skill-owned icons verified.",
);
