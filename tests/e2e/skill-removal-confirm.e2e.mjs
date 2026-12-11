// Skill removal needs a second click; cancel resets it.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.waitForTimeout(300);
  await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
  await page.waitForTimeout(300);
  await page.getByTestId("mcp-skills-tab-skills").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });

  const list = page.getByTestId("agent-skills-list");
  await list.waitFor({ timeout: 10_000 });
  const rowTestid = await list.locator('[data-testid^="agent-skill-item-"]').first().getAttribute("data-testid");
  const id = String(rowTestid).replace("agent-skill-item-", "");
  const row = page.getByTestId(`agent-skill-item-${id}`);
  const active = () => page.evaluate(() =>
    document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName || "NONE");

  const out = { id };
  await page.getByTestId(`agent-skill-remove-${id}`).click();
  out.afterFirstClick = {
    rowPresent: (await row.count()) > 0,
    confirm: await page.getByTestId(`agent-skill-remove-confirm-${id}`).count(),
    cancel: await page.getByTestId(`agent-skill-remove-cancel-${id}`).count(),
    active: await active(),
  };

  await page.addScriptTag({ content: axeSource });
  out.axe = await page.evaluate(async () => {
    const target = document.querySelector('[data-testid="agent-skills-unified"]');
    const report = await window.axe.run(target, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return report.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length }));
  });
  await page.getByTestId(`agent-skill-remove-cancel-${id}`).click();
  out.afterCancel = {
    rowPresent: (await row.count()) > 0,
    confirm: await page.getByTestId(`agent-skill-remove-confirm-${id}`).count(),
    remove: await page.getByTestId(`agent-skill-remove-${id}`).count(),
    active: await active(),
  };

  await page.getByTestId(`agent-skill-remove-${id}`).click();
  await page.getByTestId(`agent-skill-remove-confirm-${id}`).click();
  await page.waitForTimeout(200);
  out.afterConfirm = {
    rowPresent: (await row.count()) > 0,
    active: await active(),
    announcer: await page.getByTestId("agent-skills-announcer").innerText(),
  };

  console.log(JSON.stringify(out, null, 1));
  if (!out.afterFirstClick.rowPresent || out.afterFirstClick.confirm !== 1 || out.afterFirstClick.cancel !== 1) {
    throw new Error("The first click must only ask for confirmation");
  }
  if (out.afterFirstClick.active !== `agent-skill-remove-cancel-${id}`) {
    throw new Error(`The first click must focus the cancel button: ${out.afterFirstClick.active}`);
  }
  if (out.axe.length) throw new Error(`axe reported violations: ${JSON.stringify(out.axe)}`);
  if (!out.afterCancel.rowPresent || out.afterCancel.confirm !== 0 || out.afterCancel.remove !== 1) {
    throw new Error("Cancel must reset the confirmation state");
  }
  if (out.afterConfirm.rowPresent) throw new Error("The confirmed removal must delete the skill");
  if (out.afterCancel.active !== `agent-skill-remove-${id}`) {
    throw new Error(`Cancel must refocus the remove button: ${out.afterCancel.active}`);
  }
  if (!/^agent-skills-list$|^agent-skills-unified$|^agent-skill-item-/.test(String(out.afterConfirm.active))) {
    throw new Error(`Confirm must move focus to the next item or the list: ${out.afterConfirm.active}`);
  }
  if (out.afterConfirm.announcer !== "Skill removed") {
    throw new Error(`Removal was not announced: ${JSON.stringify(out.afterConfirm.announcer)}`);
  }
  console.log("skill removal confirm e2e passed");
}, {
  mcpLink: false,
  openDocument: false,
  preparePage: async (page) => page.addInitScript(() => localStorage.setItem("agent.skills", JSON.stringify([
    { id: "e2e-skill", name: "E2E Skill", description: "Seeded skill", content: "Seeded content", enabled: true },
  ]))),
});
