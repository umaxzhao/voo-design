// Desktop (1440, dark) Tab walk: welcome -> editor -> settings.
// Every stop must be visible in the viewport; the drawer must trap focus.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const bytes = fs.readFileSync(new URL("../../docs/examples/form-poster.voo", import.meta.url));

await withEditorBrowser(async ({ page }) => {
  const active = () => page.evaluate(() => {
    const node = document.activeElement;
    const rect = node?.getBoundingClientRect();
    return {
      name: node?.getAttribute?.("data-testid") || node?.getAttribute?.("aria-label") || node?.textContent?.trim().slice(0, 20) || node?.tagName,
      inView: rect ? rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1 : false,
      inDialog: Boolean(node?.closest?.('[role="dialog"]')),
      role: node?.getAttribute?.("role"),
    };
  });
  const walk = async (steps) => {
    const stops = [];
    for (let step = 0; step < steps; step += 1) {
      await page.keyboard.press("Tab");
      stops.push(await active());
    }
    return stops;
  };

  const welcome = await walk(12);
  for (const stop of welcome) if (!stop.inView) throw new Error(`Welcome focus is out of view: ${JSON.stringify(stop)}`);

  await page.evaluate(async ({ b64, name }) => {
    const binary = atob(b64);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const mod = await import("/src/canvas/store/open-project.js");
    await mod.openVooProject({ fileOrPath: new File([data], name) });
  }, { b64: bytes.toString("base64"), name: "form-poster.voo" });
  await page.waitForSelector('[data-testid="design-editor"]', { timeout: 20_000, state: "attached" });
  await page.waitForTimeout(800);
  const editor = await walk(12);
  for (const stop of editor) if (!stop.inView) throw new Error(`Editor focus is out of view: ${JSON.stringify(stop)}`);

  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  const settings = await walk(15);
  for (const stop of settings) {
    if (!stop.inDialog) throw new Error(`Tab escaped the Settings drawer: ${JSON.stringify(stop)}`);
    if (!stop.inView) throw new Error(`Settings focus is out of view: ${JSON.stringify(stop)}`);
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const afterEscape = await active();
  console.log(JSON.stringify({ welcome: welcome.length, editor: editor.length, settings: settings.length, afterEscape }));
  if (afterEscape.name !== "Settings" || afterEscape.inDialog) throw new Error(`Focus did not return to the Settings trigger: ${JSON.stringify(afterEscape)}`);
  console.log("desktop focus walk e2e passed");
}, { mcpLink: false, openDocument: false });
