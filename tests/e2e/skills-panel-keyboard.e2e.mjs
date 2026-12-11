// Skills settings panel: Tab order follows the DOM, Escape closes and restores focus.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const settings = page.getByRole("button", { name: "Settings" }).first();
  await settings.click();
  await page.getByRole("dialog", { name: /Settings|设置/ }).waitFor({ timeout: 10_000 });
  await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
  await page.getByTestId("mcp-skills-tab-skills").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });

  const label = () => page.evaluate(() =>
    document.activeElement?.getAttribute("data-testid") ||
    document.activeElement?.getAttribute("aria-label") ||
    document.activeElement?.textContent?.trim().slice(0, 24) ||
    document.activeElement?.tagName);
  const order = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="agent-skills-unified"]');
    return [...panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((node) => !node.disabled && node.getClientRects().length)
      .slice(0, 3)
      .map((node) => node.getAttribute("data-testid") || node.getAttribute("aria-label") || node.textContent.trim().slice(0, 24));
  });
  if (order.length < 3) throw new Error(`Skills panel has too few focusable controls: ${JSON.stringify(order)}`);

  await page.evaluate((testid) => document.querySelector(`[data-testid="${testid}"]`)?.focus(), order[0]);
  const walked = [await label()];
  for (let step = 0; step < 2; step += 1) {
    await page.keyboard.press("Tab");
    walked.push(await label());
  }
  console.log(JSON.stringify({ order, walked }));
  if (JSON.stringify(walked) !== JSON.stringify(order)) {
    throw new Error(`Tab order does not follow the DOM: ${JSON.stringify({ order, walked })}`);
  }

  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  const afterEscape = await page.evaluate(() => ({
    dialogs: document.querySelectorAll('[role="dialog"]').length,
    skillsVisible: Boolean(document.querySelector('[data-testid="settings-mcp-skills"]')),
    active: document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 24) || document.activeElement?.tagName,
  }));
  console.log("AFTER_ESCAPE", JSON.stringify(afterEscape));
  if (afterEscape.dialogs !== 0 || afterEscape.skillsVisible) throw new Error("Escape did not close the settings drawer");
  if (!/Settings|设置/.test(afterEscape.active)) throw new Error(`Focus did not return to the Settings trigger: ${afterEscape.active}`);
  console.log("skills panel keyboard e2e passed");
}, { mcpLink: false, openDocument: false });
