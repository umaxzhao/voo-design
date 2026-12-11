// Welcome dashboard axe audit at the desktop and mobile widths. The view
// switcher is a small icon-only control, so it also covers the WCAG 2.5.8
// 24px target minimum rather than only roles and names.
import assert from "node:assert/strict";
import axe from "axe-core";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const audit = async (page, label) => {
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document.body, {
      resultTypes: ["violations"],
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] },
    });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      count: violation.nodes.length,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }));
  });
  assert.deepEqual(violations, [], `${label}: welcome has axe violations: ${JSON.stringify(violations)}`);
};

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  await withEditorBrowser(async ({ page }) => {
    await page.addScriptTag({ content: axe.source });
    await page.getByTestId("welcome-prompt-heading").waitFor();
    await page.waitForTimeout(300);
    await audit(page, `${viewport.width}px`);
  }, {
    openDocument: false,
    mcpLink: false,
    hasTouch: viewport.width < 768,
    isMobile: viewport.width < 768,
    viewport,
  });
}

console.log("Welcome dashboard is axe-clean at 1440px and 390px.");
