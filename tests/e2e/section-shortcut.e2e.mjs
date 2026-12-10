import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
    canvas.getContext("2d").fillRect(0, 0, 40, 24);
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(",")[1]), (char) => char.charCodeAt(0));
    const e = window.__vooEditor;
    await e.insertImage(new File([bytes], "probe.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const image = e.getDocument().nodes.find((node) => node.kind === "image");
    e.selectExactly([image.id]);
    e.setTool("select");
    document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
  });
  await page.waitForTimeout(200);
  await page.keyboard.press("s");
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__vooEditor.getTool()), "healing", "S still arms healing on an image");
  await page.keyboard.press("Shift+S");
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__vooEditor.getTool()), "section", "⇧S reaches Section instead of the healing branch");
  await page.keyboard.press(`${modifier}+/`);
  await page.waitForTimeout(300);
  const sheet = page.getByRole("dialog");
  await sheet.waitFor();
  assert.ok(await sheet.getByText("⇧S", { exact: true }).count() > 0);
  assert.ok(await sheet.getByText("Section", { exact: true }).count() > 0);
  console.log(JSON.stringify({ passed: ["S heals on image", "⇧S sections", "cheatsheet ⇧S Section"] }));
});
