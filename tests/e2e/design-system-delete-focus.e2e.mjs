// Design system delete confirmation: focus enters the confirm row and Escape
// cancels only the confirmation, returning focus to Delete.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// axe-core 4.14.1 is vendored so it stays out of node_modules.
const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole("tab", { name: "Design Systems" }).click();
  await page.waitForTimeout(1200);
  await page.getByTestId("design-system-item-gd-anthropic").click();
  await page.waitForTimeout(400);
  // Duplicate a built-in so a custom (deletable) system is selected.
  await page.getByRole("button", { name: "Duplicate" }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Delete", exact: true }).first().click();
  await page.waitForTimeout(200);

  const onOpen = await page.evaluate(() => ({
    active: document.activeElement?.innerText?.trim() ?? document.activeElement?.tagName,
    inConfirmRow: Boolean(document.activeElement?.closest('[data-testid="design-system-actions"]')),
  }));

  // The confirm row paints the selected system's primary colour: its text must
  // still meet WCAG AA (4.5:1 for this 11px label), not just look branded.
  await page.addScriptTag({ content: axeSource });
  const contrast = await page.evaluate(async () => {
    const row = document.querySelector('[data-testid="design-system-actions"]');
    const report = await window.axe.run(row, { runOnly: { type: "rule", values: ["color-contrast"] } });
    return report.violations.flatMap((violation) =>
      violation.nodes.map((node) => ({ target: node.target.join(" "), summary: node.failureSummary.split("\n")[1]?.trim() })),
    );
  });
  console.log(JSON.stringify({ contrast }));
  if (contrast.length) throw new Error(`Insufficient contrast in the actions row: ${JSON.stringify(contrast)}`);

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  const afterEscape = await page.evaluate(() => ({
    active: document.activeElement?.innerText?.trim() ?? document.activeElement?.tagName,
    confirmShown: [...document.querySelectorAll("button")].some(
      (button) => button.innerText.trim() === "Confirm delete",
    ),
    drawerOpen: Boolean(document.querySelector('[data-testid="settings-drawer"]')),
  }));

  console.log(JSON.stringify({ onOpen, afterEscape }));
  if (!onOpen.inConfirmRow) throw new Error(`Focus did not enter the delete confirmation: ${onOpen.active}`);
  if (afterEscape.confirmShown) throw new Error("Escape did not cancel the delete confirmation");
  if (!afterEscape.drawerOpen) throw new Error("Escape must not close the whole Settings drawer");
  if (afterEscape.active !== "Delete") throw new Error(`Focus did not return to Delete: ${afterEscape.active}`);

  // Confirming removes the whole actions row: focus must stay in the panel on
  // the tab of the system that is now selected, not fall to body.
  await page.getByRole("button", { name: "Delete", exact: true }).first().click();
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await page.waitForTimeout(500);
  const afterConfirm = await page.evaluate(() => ({
    active: document.activeElement?.innerText?.trim().slice(0, 40) ?? document.activeElement?.tagName,
    role: document.activeElement?.getAttribute("role"),
    inDrawer: Boolean(document.activeElement?.closest('[data-testid="settings-drawer"]')),
    drawerOpen: Boolean(document.querySelector('[data-testid="settings-drawer"]')),
  }));
  console.log(JSON.stringify({ afterConfirm }));
  if (!afterConfirm.inDrawer) throw new Error(`Focus left Settings after confirming delete: ${afterConfirm.active}`);
  if (afterConfirm.role !== "tab") throw new Error(`Focus should land on the selected system tab: ${afterConfirm.active}`);
  if (!afterConfirm.drawerOpen) throw new Error("Deleting a system must not close Settings");

  // Rename replaces the actions row with an input: cancelling or submitting
  // must hand focus back to the Rename button, not to body.
  const activeInDrawer = () => page.evaluate(() => ({
    text: document.activeElement?.innerText?.trim().slice(0, 40) ?? document.activeElement?.tagName,
    inDrawer: Boolean(document.activeElement?.closest('[data-testid="settings-drawer"]')),
  }));
  // The delete above left Auto selected, which has no actions row: pick a preset
  // and duplicate it so a custom system with Rename is selected again.
  await page.getByTestId("design-system-item-gd-anthropic").click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Duplicate" }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Rename" }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Cancel", exact: true }).first().click();
  await page.waitForTimeout(300);
  const afterRenameCancel = await activeInDrawer();
  console.log(JSON.stringify({ afterRenameCancel }));
  if (!afterRenameCancel.inDrawer) throw new Error(`Focus left Settings after cancelling rename: ${afterRenameCancel.text}`);
  await page.getByRole("button", { name: "Rename" }).first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const afterRenameSubmit = await activeInDrawer();
  console.log(JSON.stringify({ afterRenameSubmit }));
  if (!afterRenameSubmit.inDrawer) throw new Error(`Focus left Settings after renaming: ${afterRenameSubmit.text}`);
  console.log("design system delete focus e2e passed");
}, { mcpLink: false, openDocument: false });
