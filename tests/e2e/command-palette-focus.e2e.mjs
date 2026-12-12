// Open a real .voo document, then check the command palette focus return.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const bytes = fs.readFileSync(new URL("../../docs/examples/form-poster.voo", import.meta.url));

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async ({ b64, name }) => {
    const binary = atob(b64);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const mod = await import("/src/canvas/store/open-project.js");
    await mod.openVooProject({ fileOrPath: new File([data], name) });
  }, { b64: bytes.toString("base64"), name: "form-poster.voo" });
  await page.waitForSelector('[data-testid="editor-pages"]', { timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('[data-testid="editor-pages"]')?.focus());
  const before = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  await page.keyboard.press("Meta+k");
  await page.waitForTimeout(400);
  const opened = await page.locator('[role="dialog"]').last().isVisible().catch(() => false);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  console.log(JSON.stringify({ before, opened, after }));
  if (before !== "editor-pages") throw new Error(`Stage was not focused: ${before}`);
  if (!opened) throw new Error("Command palette did not open");
  if (after !== "editor-pages") throw new Error(`Focus did not return to the stage: ${after}`);
  console.log("command palette focus e2e passed");
}, { mcpLink: false, openDocument: false });
