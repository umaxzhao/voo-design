import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// A recent project whose cover file no longer exists must degrade once:
// one retry without the embedded preview, then the placeholder stays and no
// further reads or warnings happen when the workspace re-renders.
await withEditorBrowser(async ({ page }) => {
  const warnings = [];
  page.on("console", (message) => {
    if (
      message.type() === "warning" &&
      message.text().includes("Project cover unavailable") &&
      message.text().includes("MissingCover.voo")
    ) {
      warnings.push(message.text());
    }
  });

  await page.evaluate(async () => {
    const { addRecentFile } = await import("/src/canvas/store/recent_files.js");
    addRecentFile({ name: "MissingCover.voo", path: "MissingCover.voo" });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("welcome-prompt-heading").waitFor();

  const card = page
    .locator("[data-welcome-file-id]")
    .filter({ has: page.getByRole("button", { name: "MissingCover.voo", exact: true }) });
  await card.waitFor();

  await page.waitForTimeout(2500);
  for (let i = 0; i < 3; i += 1) {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("voo:workspace-changed")));
    await page.waitForTimeout(500);
  }

  assert.equal(warnings.length, 1, `expected one warning, got ${warnings.length}: ${warnings.slice(0, 3).join(" | ")}`);
  assert.equal(await card.getByTestId("welcome-file-cover-image").count(), 0, "placeholder expected, not a cover image");
  console.log("PASS  one warning after retry, placeholder kept, no repeat on workspace change");
});
