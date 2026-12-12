// The export bridge listener must be alive when the user clicks Export.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const bytes = fs.readFileSync(new URL("../../docs/examples/form-poster.voo", import.meta.url));

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async ({ b64, name }) => {
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    window.__exportNet = new Set();
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      if (this === window && type === "voo:editor-export") window.__exportNet.add(listener);
      return add.call(this, type, listener, options);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      if (this === window && type === "voo:editor-export") window.__exportNet.delete(listener);
      return remove.call(this, type, listener, options);
    };
    const binary = atob(b64);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const mod = await import("/src/canvas/store/open-project.js");
    await mod.openVooProject({ fileOrPath: new File([data], name) });
  }, { b64: bytes.toString("base64"), name: "form-poster.voo" });
  await page.waitForSelector('[data-testid="design-editor"]', { timeout: 20_000, state: "attached" });
  await page.waitForTimeout(800);
  const netBeforeClick = await page.evaluate(() => window.__exportNet.size);
  console.log(JSON.stringify({ netBeforeClick }));
  if (netBeforeClick < 1) throw new Error(`No export listener is registered at click time: ${netBeforeClick}`);

  await page.getByTestId("titlebar-export").click();
  await page.locator('[role="dialog"]').last().waitFor({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const closed = await page.evaluate(() => Boolean(document.querySelector('[role="dialog"]')));
  if (closed) throw new Error("Escape did not close the Export dialog");
  console.log("export bridge stability e2e passed");
}, { mcpLink: false, openDocument: false });
