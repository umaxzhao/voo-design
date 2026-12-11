// Old-format stored skills are repaired on load and the UI says so.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(
  async ({ page }) => {
    await page.evaluate(() => {
      localStorage.setItem("agent.skills", JSON.stringify([{ content: "legacy body" }]));
    });
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Settings" }).first().click();
    await page.waitForTimeout(300);
    await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
    await page.waitForTimeout(300);
    await page.getByTestId("mcp-skills-tab-skills").focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });

    await page.getByTestId("agent-skills-upgraded").waitFor({ timeout: 5_000 });
    assert.match(await page.getByTestId("agent-skills-list").textContent(), /Untitled Skill/);
    console.log("skills legacy-format e2e passed");
  },
  { mcpLink: false, openDocument: false },
);
