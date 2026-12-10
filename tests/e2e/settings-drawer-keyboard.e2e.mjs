// Settings drawer keyboard details: tab arrows, Tab exit, aria-expanded, Escape.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Settings" }).first();
  await trigger.click();
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(300);
  const active = () => page.evaluate(() =>
    document.activeElement?.getAttribute("data-testid") ||
    document.activeElement?.getAttribute("aria-label") ||
    document.activeElement?.textContent?.trim().slice(0, 30) ||
    document.activeElement?.tagName);

  // Arrow keys walk through at least three sections, selection follows focus.
  const selected = page.locator('[role="tab"][aria-selected="true"]').first();
  await selected.focus();
  const walked = [await active()];
  for (let step = 0; step < 2; step += 1) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    const state = await page.evaluate(() => ({
      active: document.activeElement?.textContent?.trim(),
      selected: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim(),
      tabIndex: document.activeElement?.getAttribute("tabindex"),
    }));
    console.log(JSON.stringify(state));
    if (state.active !== state.selected) throw new Error("Arrow key did not move focus with selection");
    if (state.tabIndex !== "0") throw new Error("Selected tab is not the roving tab stop");
    walked.push(state.active);
  }
  if (new Set(walked).size < 3) throw new Error(`Expected 3 distinct sections, got ${JSON.stringify(walked)}`);

  // Tab leaves the tab strip.
  await page.keyboard.press("Tab");
  const afterTab = await page.evaluate(() => document.activeElement?.getAttribute("role") || document.activeElement?.tagName);
  if (afterTab === "tab") throw new Error("Tab stayed on the tab strip");

  // Collapsible group exposes aria-expanded and toggles.
  await page.getByRole("tab", { name: /MCP & Skills|MCP 与技能/ }).first().click();
  await page.waitForTimeout(400);
  await page.getByTestId("mcp-skills-tab-skills").click();
  await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });
  const toggle = page.getByTestId("agent-skills-form-toggle");
  await toggle.waitFor({ timeout: 10_000 });
  const expandedBefore = await toggle.getAttribute("aria-expanded");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  const expandedAfter = await toggle.getAttribute("aria-expanded");
  await page.waitForTimeout(400);
  const controls = await page.evaluate(() => {
    const button = document.querySelector('[data-testid="agent-skills-form-toggle"]');
    const id = button?.getAttribute("aria-controls");
    return { id, exists: Boolean(id && document.getElementById(id)) };
  });
  console.log(JSON.stringify({ expandedBefore, expandedAfter, controls }));
  if (expandedBefore !== "false" || expandedAfter !== "true") throw new Error("Collapsible did not toggle with aria-expanded");
  if (!controls.id || !controls.exists) throw new Error(`aria-controls target is missing: ${JSON.stringify(controls)}`);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const collapsedAgain = await toggle.getAttribute("aria-expanded");
  if (collapsedAgain !== "false") throw new Error(`Collapsible did not collapse again: ${collapsedAgain}`);

  // Escape closes and focus returns to the trigger.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  const closed = await page.evaluate(() => ({
    dialogs: document.querySelectorAll('[role="dialog"]').length,
    active: document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 20),
  }));
  console.log("CLOSED", JSON.stringify(closed));
  if (closed.dialogs !== 0) throw new Error("Escape did not close the drawer");
  if (closed.active !== "Settings") throw new Error(`Focus did not return to Settings: ${closed.active}`);
  console.log("settings drawer keyboard e2e passed");
}, { mcpLink: false, openDocument: false });
