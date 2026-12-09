// Comment pins must follow a canvas pan without rebuilding their React tree
// every frame. Counts are budgets, not exact numbers: engine notifications can
// still cause a couple of renders during one gesture.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(() => {
    const e = window.__vooEditor;
    const doc = e.getDocument();
    const now = Date.now();
    e.setDoc({ ...doc, comments: [
      { id: "pan-pin-1", x: 400, y: 300, createdAt: now, messages: [{ id: "m1", body: "First pin body", createdAt: now }] },
      { id: "pan-pin-2", x: 560, y: 380, createdAt: now, messages: [{ id: "m2", body: "Second pin body", createdAt: now }] },
    ] });
  });
  await page.getByTestId("editor-comments-toggle").click();
  await page.getByTestId("editor-comments-panel").waitFor();
  await page.getByTestId("editor-comment-pin").first().waitFor();
  const pin = page.locator('[data-testid="editor-comment-pin"][data-comment-id="pan-pin-1"]');
  const before = await pin.boundingBox();
  // Let the mount/open guard settle so only the pan is measured.
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    window.__vooTestOverlayRenders = 0;
    window.__vooTestLayerPanelRenders = 0;
    window.__vooEditor.setTool("hand");
  });
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(460, 300, { steps: 20 });
  await page.mouse.up({ button: "middle" });
  await page.evaluate(() => window.__vooEditor.setTool("select"));
  const counts = await page.evaluate(() => ({
    overlay: window.__vooTestOverlayRenders,
    layerPanel: window.__vooTestLayerPanelRenders,
  }));
  const after = await pin.boundingBox();
  assert.ok(after.x < before.x && after.y < before.y,
    `pin follows pan: ${JSON.stringify({ before, after })}`);
  assert.ok(counts.overlay <= 6,
    `overlays must not rebuild per frame: ${counts.overlay} renders for 20 pan steps`);
  assert.ok(counts.layerPanel <= 3,
    `layer panel must not rebuild per frame: ${counts.layerPanel} renders for 20 pan steps`);
  await page.locator('[data-testid="editor-comment-pin"][data-comment-id="pan-pin-2"]').click();
  assert.equal(await page.evaluate(() =>
    document.querySelector('[data-testid="editor-comments-list"] [data-comment-id="pan-pin-2"]')
      ?.className.includes("bg-neutral-800") ?? false), true, "pin still selects its thread after pan");
  console.log("comment pan render budget", counts);
});
