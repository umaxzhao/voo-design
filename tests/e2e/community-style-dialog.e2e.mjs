import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const AXE_CDN = "https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js";
async function openStylesGallery(page) {
  const sidebar = page.getByTestId("welcome-sidebar");
  await sidebar.waitFor({ state: "attached" });
  const sidebarToggle = page.getByTestId("welcome-sidebar-toggle");
  if (await sidebarToggle.isVisible().catch(() => false)) await sidebarToggle.click();
  await sidebar.getByRole("button", { name: "Community", exact: true }).click();
  await page.getByTestId("community-tab-styles").click();
  await page.getByTestId("community-styles-gallery").waitFor();
}

/** axe-core is not a project dependency, so load the pinned build once. */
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

await withEditorBrowser(
  async ({ page }) => {
    await openStylesGallery(page);

    const card = page.getByTestId("community-style-card-native");
    await card.click();
    const dialog = page.getByTestId("community-style-dialog");
    await dialog.waitFor();

    // Modal semantics and accessible name.
    assert.equal(await dialog.getAttribute("aria-modal"), "true");
    assert.equal(await dialog.getAttribute("aria-labelledby"), "style-dialog-title");
    assert.equal(await page.locator("#style-dialog-title").innerText(), "Native");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Close");

    const prompt = dialog.getByTestId("design-style-prompt-content");
    // The full design brief is long enough to overflow at 390px.
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="design-style-prompt-content"]')
          ?.textContent.includes("[Design System: native]"),
    );

    // Long content at 390px: no horizontal overflow, both the dialog and the
    // prompt scroll, and the prompt is keyboard-scrollable.
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390.5, JSON.stringify(box));
    assert.equal(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), 0);
    assert.ok(await dialog.evaluate((el) => el.scrollHeight > el.clientHeight));
    assert.ok(await prompt.evaluate((el) => el.scrollHeight > el.clientHeight));
    assert.equal(await prompt.getAttribute("tabindex"), "0");
    await prompt.focus();
    await page.keyboard.press("PageDown");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="design-style-prompt-content"]')?.scrollTop > 0,
    );
    const dialogScrollBefore = await dialog.evaluate((el) => el.scrollTop);
    await page.mouse.move(box.x + box.width / 2, box.y + 20);
    await page.mouse.wheel(0, 500);
    await page.waitForFunction((before) => {
      const el = document.querySelector('[data-testid="community-style-dialog"]');
      return el && el.scrollTop > before;
    }, dialogScrollBefore);

    // Focus stays in the modal while tabbing backwards.
    await page.keyboard.press("Shift+Tab");
    assert.equal(
      await page.evaluate(() =>
        document
          .querySelector('[data-testid="community-style-dialog"]')
          ?.contains(document.activeElement),
      ),
      true,
    );

    // axe (WCAG A/AA) on the open dialog.
    assert.deepEqual(await runAxe(page, '[data-testid="community-style-dialog"]'), []);

    // Escape closes and returns focus to the card that opened the dialog.
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "community-style-card-native",
    );

    // A design-system dialog lazy-loads its previews.
    await page.getByPlaceholder("Search design styles…").fill("Figma");
    const brandCard = page.getByTestId("community-style-card-brand-figma");
    await brandCard.click();
    await dialog.waitFor();
    const previews = dialog.locator("img");
    assert.ok((await previews.count()) >= 1);
    for (const preview of await previews.all()) {
      assert.equal(await preview.getAttribute("loading"), "lazy");
      assert.equal(await preview.getAttribute("decoding"), "async");
    }
    assert.deepEqual(await runAxe(page, '[data-testid="community-style-dialog"]'), []);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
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
  "Community style dialog at 390px: axe, Escape/focus return, modal tab containment, keyboard/pointer scrolling and lazy previews passed.",
);
