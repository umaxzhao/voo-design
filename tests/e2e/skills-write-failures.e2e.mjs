// Two skill settings failing in the same task must both stay retryable: the
// first failure cannot be hidden by the second write, and each retry applies
// its own value. The panel-state checks run against the real editor UI.
import assert from "node:assert/strict";
import { EXTERNAL_SKILL_PACKAGES } from "../../src/shared/agent_skills.js";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.waitForTimeout(300);
  await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
  await page.waitForTimeout(300);
  await page.getByTestId("mcp-skills-tab-skills").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });

  const packId = EXTERNAL_SKILL_PACKAGES[0].id;
  const skillId = "e2e-skill";
  const toggle = () => page.locator(`[data-testid="agent-skill-item-${skillId}"] [role="switch"]`);
  const install = () => page.getByTestId(`agent-skill-install-${packId}`);
  const toggleChecked = () => toggle().getAttribute("aria-checked");

  const before = { toggle: await toggleChecked() };
  await page.evaluate(([packId]) => {
    window.__originalSetItem = localStorage.setItem;
    localStorage.setItem = () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
    document.querySelector('[data-testid="agent-skill-item-e2e-skill"] [role="switch"]').click();
    document.querySelector(`[data-testid="agent-skill-install-${packId}"]`).click();
  }, [packId]);

  await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
  await page.getByTestId("agent-skills-retry").waitFor({ timeout: 5_000 });
  await page.waitForTimeout(200);

  const afterFailure = {
    toggle: await toggleChecked(),
    // Both optimistic states rolled back: the pack is installable again.
    install: await install().count(),
    error: await page.getByTestId("agent-skills-error").innerText(),
  };
  assert.equal(afterFailure.toggle, before.toggle, "a failed skills write rolls the switch back");
  assert.equal(afterFailure.install, 1, "a failed pack write rolls the install state back");
  assert.match(afterFailure.error, /storage|存储/i);

  await page.evaluate(() => {
    localStorage.setItem = window.__originalSetItem;
  });
  await page.getByTestId("agent-skills-retry").click();
  await page.getByTestId("agent-skills-error").waitFor({ state: "detached", timeout: 5_000 });
  await page.waitForFunction(
    ([packId]) => {
      const packs = JSON.parse(localStorage.getItem("agent.externalSkillPacks") || "{}");
      const skills = JSON.parse(localStorage.getItem("agent.skills") || "[]");
      return packs[packId]?.status === "pending" &&
        skills.find((skill) => skill.id === "e2e-skill")?.enabled === false;
    },
    [packId],
    { timeout: 5_000 },
  );
  const afterRetry = {
    toggle: await toggleChecked(),
    packPending: (await page.getByTestId(`agent-skill-external-status-${packId}`).count()) > 0,
  };
  assert.notEqual(afterRetry.toggle, before.toggle, "the retried skills write applies its value");
  assert.equal(afterRetry.packPending, true, "the retried pack write applies its value");

  // Reopening reads the persisted values, not just the in-memory ones.
  await page.reload();
  await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.waitForTimeout(300);
  await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
  await page.waitForTimeout(300);
  await page.getByTestId("mcp-skills-tab-skills").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });
  const reopened = {
    toggle: await page
      .locator(`[data-testid="agent-skill-item-${skillId}"] [role="switch"]`)
      .getAttribute("aria-checked"),
    packPending: (await page.getByTestId(`agent-skill-external-status-${packId}`).count()) > 0,
  };
  assert.equal(reopened.toggle, afterRetry.toggle, "the skills write survives a reopen");
  assert.equal(reopened.packPending, true, "the pack write survives a reopen");

  console.log(JSON.stringify({ before, afterFailure, afterRetry, reopened }, null, 1));
  console.log("skills write failures e2e passed");
}, {
  mcpLink: false,
  openDocument: false,
  preparePage: async (page) =>
    page.addInitScript(() => {
      if (localStorage.getItem("agent.skills")) return;
      localStorage.setItem("agent.skills", JSON.stringify([
        { id: "e2e-skill", name: "E2E Skill", description: "Seeded skill", content: "Seeded content", enabled: true },
      ]));
    }),
});
