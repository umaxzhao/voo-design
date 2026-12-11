import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(
  async ({ page }) => {
    await page.evaluate(async () => {
      const { mountTooltipHarness } = await import("/tests/e2e/tooltip-harness.jsx");
      window.__tooltipHarness = mountTooltipHarness();
    });
    const enabled = page.getByTestId("tip-enabled");
    const tooltip = page.getByTestId("editor-tooltip");

    // Hover shows one tooltip and describes the trigger itself.
    await enabled.hover();
    await tooltip.waitFor();
    assert.match(await tooltip.innerText(), /Enabled tip/);
    const tooltipId = await tooltip.getAttribute("id");
    assert.ok(tooltipId);
    assert.equal(await enabled.getAttribute("aria-describedby"), tooltipId);

    // Escape dismisses it and removes the description.
    await page.waitForTimeout(150);
    await page.keyboard.press("Escape");
    await tooltip.waitFor({ state: "detached" });
    assert.equal(await enabled.getAttribute("aria-describedby"), null);

    // Focus is the keyboard trigger.
    await enabled.focus();
    await tooltip.waitFor();
    assert.equal(await enabled.getAttribute("aria-describedby"), await tooltip.getAttribute("id"));
    await enabled.blur();
    await tooltip.waitFor({ state: "detached" });

    // A disabled child is reachable by keyboard through its focusable group.
    await enabled.focus();
    await page.keyboard.press("Tab");
    await page.waitForFunction(
      () =>
        document.activeElement?.tagName === "SPAN" &&
        document.activeElement?.getAttribute("aria-label") === "Disabled tip",
    );
    await tooltip.waitFor();
    assert.match(await tooltip.innerText(), /Disabled tip/);
    // Same sentence as the group name: no duplicated description.
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-describedby")),
      null,
    );
    await page.keyboard.press("Escape");
    await tooltip.waitFor({ state: "detached" });

    // A distinct reason is still linked from the focusable group.
    await page.keyboard.press("Tab");
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("aria-label") === "Locked control" &&
        Boolean(document.activeElement?.getAttribute("aria-describedby")),
    );
    await tooltip.waitFor();
    assert.match(await tooltip.innerText(), /Layer is locked/);
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-describedby")),
      await tooltip.getAttribute("id"),
    );
    await page.keyboard.press("Escape");
    await tooltip.waitFor({ state: "detached" });

    // An explicitly suppressed tooltip never appears.
    await page.getByTestId("tip-suppressed").hover();
    await page.waitForTimeout(350);
    assert.equal(await page.getByTestId("editor-tooltip").count(), 0);
    await page.evaluate(() => window.__tooltipHarness.close());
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
  "Tooltips: hover and focus triggers, aria-describedby on the trigger, Escape dismissal, disabled-child wrapper and suppressed state passed.",
);
