// Narrow-screen layout and keyboard reachability of the skills settings panel.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(
  async ({ page }) => {
    await page.getByRole("button", { name: "Settings" }).first().click();
    await page.waitForTimeout(300);
    await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
    await page.waitForTimeout(300);
    await page.getByTestId("mcp-skills-tab-skills").focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });

    const report = await page.evaluate(() => {
      const box = (el) => {
        const rect = el.getBoundingClientRect();
        return { w: Math.round(rect.width), h: Math.round(rect.height) };
      };
      const label = (el) =>
        el.getAttribute("data-testid") ||
        el.getAttribute("aria-label") ||
        (el.textContent || "").trim().slice(0, 24) ||
        el.tagName;
      const panel = document.querySelector('[data-testid="agent-skills-unified"]');
      const controls = [...panel.querySelectorAll("button, input, [role=switch], a")].map((el) => ({
        label: label(el),
        tag: el.tagName,
        box: box(el),
      }));
      return { viewport: { w: innerWidth, h: innerHeight }, overflowX: document.documentElement.scrollWidth > innerWidth, controls };
    });

    const tabOrder = [];
    const focusStyles = [];
    await page.getByTestId("agent-skills-search").focus();
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(() => {
        const el = document.activeElement;
        const style = getComputedStyle(el);
        return {
          label: el?.getAttribute("data-testid") || el?.getAttribute("aria-label") || el?.tagName || "NONE",
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          outlineColor: style.outlineColor,
          boxShadow: style.boxShadow,
        };
      });
      tabOrder.push(stop.label);
      focusStyles.push(stop);
    }

    const under44 = report.controls.filter((control) => control.box.w < 44 || control.box.h < 44);
    console.log(
      JSON.stringify(
        { viewport: report.viewport, overflowX: report.overflowX, controls: report.controls.length, under44, tabOrder, focusStyles },
        null,
        2,
      ),
    );

    assert.equal(report.overflowX, false, "the skills panel must not scroll horizontally at 390px");
    assert.deepEqual(under44, [], "every skills control must keep a >=44px hit area");
    assert.equal(new Set(tabOrder).size, tabOrder.length, "Tab must not revisit the same control");
    assert.match(tabOrder[0], /^agent-skill-preset-link-preset-/, "the first Tab stop is the preset source link");
    assert.match(tabOrder[1], /^agent-skill-details-preset-/, "the second Tab stop is the details button");
    assert.match(tabOrder[2], /^agent-skill-preset-toggle-preset-/, "the third Tab stop is the preset toggle");
    for (const stop of focusStyles) {
      const outlineVisible =
        stop.outlineWidth !== "0px" && stop.outlineStyle !== "none" && !/rgba\(0, 0, 0, 0\)|transparent/.test(stop.outlineColor);
      assert.equal(
        stop.boxShadow !== "none" || outlineVisible,
        true,
        `${stop.label} must show a focus indicator (outline ${stop.outlineWidth} ${stop.outlineColor}, shadow ${stop.boxShadow})`,
      );
    }
    console.log("skills narrow-panel e2e passed");
  },
  { mcpLink: false, openDocument: false, viewport: { width: 390, height: 844 } },
);
