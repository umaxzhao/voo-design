// External pack version refresh: outdated -> updated, and a failed write.
import assert from "node:assert/strict";
import { EXTERNAL_SKILL_PACKAGES } from "../../src/shared/agent_skills.js";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const width = Number(process.env.VOO_E2E_WIDTH || 390);
const height = width < 600 ? 844 : 1000;
const pack = EXTERNAL_SKILL_PACKAGES[0];

const openSkills = async (page) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.waitForTimeout(300);
  await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
  await page.waitForTimeout(300);
  await page.getByTestId("mcp-skills-tab-skills").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });
};

const seed = async (page, version) => {
  await page.evaluate(
    ({ packId, packName, version }) => {
      localStorage.setItem(
        "agent.skills",
        JSON.stringify([{ id: packId, name: packName, description: "", content: "pack body", enabled: true }]),
      );
      localStorage.setItem(
        "agent.externalSkillPacks",
        JSON.stringify({ [packId]: { status: "installable", requestedAt: null, version } }),
      );
    },
    { packId: pack.id, packName: pack.name, version },
  );
  await page.reload();
  await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
  await openSkills(page);
};

await withEditorBrowser(
  async ({ page }) => {
    // Run 1: an outdated pack can be refreshed.
    await seed(page, "1.0.0");
    const versionLine = page.getByTestId(`agent-skill-external-version-${pack.id}`);
    assert.match(await versionLine.textContent(), new RegExp(`v1\\.0\\.0 → v${pack.version}`));
    await page.getByTestId(`agent-skill-external-refresh-${pack.id}`).click();
    await page.getByTestId(`agent-skill-external-notice-${pack.id}`).waitFor({ timeout: 5_000 });
    assert.match(await versionLine.textContent(), /up to date|已是最新/);
    assert.equal(await page.getByTestId(`agent-skill-external-refresh-${pack.id}`).count(), 0, "the refresh button hides once current");
    console.log(`run 1 passed at ${width}px`);

    // Run 2: a failed write keeps the old version and offers a retry.
    await seed(page, "1.0.0");
    await page.evaluate(() => {
      window.__originalSetItem = localStorage.setItem;
      localStorage.setItem = () => {
        throw new DOMException("quota", "QuotaExceededError");
      };
    });
    await page.getByTestId(`agent-skill-external-refresh-${pack.id}`).click();
    await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
    assert.match(await page.getByTestId("agent-skills-error").textContent(), /storage|存储/i);
    assert.match(await versionLine.textContent(), /v1\.0\.0/, "the version rolls back");
    await page.evaluate(() => {
      localStorage.setItem = window.__originalSetItem;
    });
    await page.getByTestId("agent-skills-retry").click();
    await page.getByTestId("agent-skills-error").waitFor({ state: "detached", timeout: 5_000 });
    assert.match(await versionLine.textContent(), /up to date|已是最新/, "the retry applies the update");
    console.log(`run 2 passed at ${width}px`);
  },
  { mcpLink: false, openDocument: false, viewport: { width, height } },
);
console.log(`skills pack refresh e2e passed at ${width}px`);
