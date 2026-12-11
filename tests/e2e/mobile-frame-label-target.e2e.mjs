// Coarse pointer (mobile): the frame label hit area is at least 44px tall.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const bytes = fs.readFileSync(new URL("../../docs/examples/form-poster.voo", import.meta.url));

await withEditorBrowser(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(async ({ b64, name }) => {
    const binary = atob(b64);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const mod = await import("/src/canvas/store/open-project.js");
    await mod.openVooProject({ fileOrPath: new File([data], name) });
  }, { b64: bytes.toString("base64"), name: "form-poster.voo" });
  await page.waitForSelector('[data-testid="design-editor"]', { timeout: 20_000, state: "attached" });
  await page.waitForTimeout(800);
  for (const [width, height] of [[320, 640], [375, 667], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const result = await page.evaluate(() => {
      const label = document.querySelector('[data-testid="editor-canvas-frame-label"]');
      const rect = label?.getBoundingClientRect();
      return { coarse: matchMedia("(pointer: coarse)").matches, height: rect ? Math.round(rect.height) : null, width: rect ? Math.round(rect.width) : null };
    });
    console.log(JSON.stringify({ viewport: `${width}x${height}`, ...result }));
    if (!result.coarse) throw new Error(`Test context is not a coarse pointer at ${width}x${height}`);
    if (!result.height || result.height < 44) throw new Error(`Frame label target is ${result.height}px at ${width}x${height}, expected >= 44px`);
  }
  console.log("mobile frame label target e2e passed");
}, { mcpLink: false, openDocument: false, hasTouch: true });
