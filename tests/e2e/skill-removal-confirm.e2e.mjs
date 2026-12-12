// Skill removal needs a second click; cancel resets it and the undo offer
// restores exactly what the removal changed.
import fs from "node:fs";
import { UNDO_REMOVE_MS } from "../../src/shared/agent_skills.js";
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
  const secondId = "e2e-second";
  const row = page.getByTestId(`agent-skill-item-${id}`);
  const active = () => page.evaluate(() =>
    document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName || "NONE");
  const announcer = () => page.getByTestId("agent-skills-announcer").innerText();
  const storedSkillIds = () => page.evaluate(() => JSON.parse(localStorage.getItem("agent.skills") || "[]").map((skill) => skill.id));
  const storedPackState = () => page.evaluate(() => localStorage.getItem("agent.externalSkillPacks"));

  const out = { id };
  const packsBefore = await storedPackState();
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
    announcer: await announcer(),
  };

  await page.getByTestId(`agent-skill-remove-${id}`).click();
  await page.getByTestId(`agent-skill-remove-confirm-${id}`).click();
  await page.waitForTimeout(200);
  out.afterConfirm = {
    rowPresent: (await row.count()) > 0,
    active: await active(),
    announcer: await announcer(),
    undoVisible: (await page.getByTestId("agent-skills-undo-remove").count()) > 0,
    storedIds: await storedSkillIds(),
    // A plain skill does not touch the external pack setting.
    packsUnchanged: (await storedPackState()) === packsBefore,
  };

  await page.getByTestId("agent-skills-undo-remove").click();
  await page.waitForTimeout(200);
  out.afterUndo = {
    rowPresent: (await row.count()) > 0,
    active: await active(),
    announcer: await announcer(),
    undoVisible: (await page.getByTestId("agent-skills-undo-remove").count()) > 0,
    storedIds: await storedSkillIds(),
  };

  // The undo offer expires; the restored row stays.
  await page.getByTestId(`agent-skill-remove-${id}`).click();
  await page.getByTestId(`agent-skill-remove-confirm-${id}`).click();
  await page.waitForTimeout(UNDO_REMOVE_MS + 500);
  out.afterTimeout = {
    undoVisible: (await page.getByTestId("agent-skills-undo-remove").count()) > 0,
    rowPresent: (await row.count()) > 0,
  };

  // Two removals and undos in a row restore the entry once, without duplicates.
  await page.getByTestId(`agent-skill-remove-${secondId}`).click();
  await page.getByTestId(`agent-skill-remove-confirm-${secondId}`).click();
  await page.getByTestId("agent-skills-undo-remove").click();
  await page.getByTestId(`agent-skill-remove-${secondId}`).click();
  await page.getByTestId(`agent-skill-remove-confirm-${secondId}`).click();
  await page.getByTestId("agent-skills-undo-remove").click();
  await page.waitForTimeout(300);
  out.afterConsecutiveUndo = {
    ids: await storedSkillIds(),
    rows: await page.getByTestId(`agent-skill-item-${secondId}`).count(),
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
  if (out.afterCancel.active !== `agent-skill-remove-${id}`) {
    throw new Error(`Cancel must refocus the remove button: ${out.afterCancel.active}`);
  }
  if (!/cancelled|已取消/.test(out.afterCancel.announcer)) {
    throw new Error(`Cancel was not announced: ${JSON.stringify(out.afterCancel.announcer)}`);
  }
  if (out.afterConfirm.rowPresent) throw new Error("The confirmed removal must delete the skill");
  if (!/^agent-skills-list$|^agent-skills-unified$|^agent-skill-(?:item|details)-/.test(String(out.afterConfirm.active))) {
    throw new Error(`Confirm must move focus to the next item or the list: ${out.afterConfirm.active}`);
  }
  if (out.afterConfirm.announcer !== "Skill removed") {
    throw new Error(`Removal was not announced: ${JSON.stringify(out.afterConfirm.announcer)}`);
  }
  if (!out.afterConfirm.undoVisible) throw new Error("The removal must offer an undo");
  if (out.afterConfirm.storedIds.includes(id)) throw new Error("The removal must be persisted");
  if (!out.afterConfirm.packsUnchanged) throw new Error("A plain skill removal must not write the pack setting");
  if (!out.afterUndo.rowPresent) throw new Error("Undo must restore the row");
  if (out.afterUndo.active !== `agent-skill-details-${id}`) {
    throw new Error(`Undo must focus the restored row: ${out.afterUndo.active}`);
  }
  if (!/undone|已撤销/.test(out.afterUndo.announcer)) {
    throw new Error(`Undo was not announced: ${JSON.stringify(out.afterUndo.announcer)}`);
  }
  if (out.afterUndo.undoVisible) throw new Error("Undo is spent after it runs");
  if (!out.afterUndo.storedIds.includes(id)) throw new Error("Undo must be persisted");
  if (out.afterTimeout.undoVisible) throw new Error("The undo offer must expire");
  if (out.afterTimeout.rowPresent) throw new Error("An expired undo must keep the skill removed");
  const ids = out.afterConsecutiveUndo.ids;
  if (ids.filter((entry) => entry === secondId).length !== 1) {
    throw new Error(`Consecutive undos must restore the skill once: ${JSON.stringify(ids)}`);
  }
  if (out.afterConsecutiveUndo.rows !== 1) {
    throw new Error("A restored skill must render exactly one row");
  }
  console.log("skill removal confirm e2e passed");
}, {
  mcpLink: false,
  openDocument: false,
  preparePage: async (page) =>
    page.addInitScript(() => {
      if (localStorage.getItem("agent.skills")) return;
      localStorage.setItem("agent.skills", JSON.stringify([
        { id: "e2e-skill", name: "E2E Skill", description: "Seeded skill", content: "Seeded content", enabled: true },
        { id: "e2e-second", name: "E2E Second", description: "Second seeded skill", content: "More content", enabled: true },
      ]));
    }),
});
