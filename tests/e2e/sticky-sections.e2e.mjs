import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 460 });
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 120, height: 80, fill: "#ff0000" }), id: "target", name: "Target",
        effects: {
          shadow: { enabled: true, color: "#000000", blur: 8, offsetX: 2, offsetY: 2, opacity: 50 },
          glow: { enabled: true, color: "#00ff00", blur: 8, opacity: 50 },
          innerShadow: { enabled: true, color: "#000000", blur: 8, offsetX: 2, offsetY: 2, spread: 0, opacity: 50 },
          innerGlow: { enabled: true, color: "#ffffff", blur: 8, size: 2, opacity: 50 },
          bevel: { enabled: true, depth: 50, size: 6, angle: 120 },
          satin: { enabled: true, color: "#000000", blur: 8, distance: 5, angle: 120, opacity: 50 },
        } },
    ] });
    e.selectExactly(["target"]);
  });
  await page.waitForTimeout(400);
  const scroller = page.getByTestId("editor-properties-panel").locator(".overflow-y-auto").first();
  await scroller.waitFor();
  const header = page.getByRole("button", { name: "Transform section", exact: true }).first().locator("xpath=..");
  assert.equal(await header.evaluate((el) => getComputedStyle(el).position), "sticky", "section header is sticky");
  const scrollBox = await scroller.boundingBox();
  await scroller.evaluate((el) => { el.scrollTop = 60; });
  await page.waitForTimeout(150);
  const headerBox = await header.boundingBox();
  assert.ok(headerBox.y >= scrollBox.y - 2 && headerBox.y <= scrollBox.y + 6, `header stays at the top: ${JSON.stringify({ scrollBox, headerBox })}`);
  const toggle = page.getByRole("button", { name: "Transform section", exact: true }).first();
  await toggle.click();
  await page.waitForTimeout(150);
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  const stored = await page.evaluate(async () => {
    const { loadEditorPanelSectionState } = await import("/src/canvas/components/editor_panel_preferences.js");
    return loadEditorPanelSectionState().transform ?? null;
  });
  assert.equal(stored, false, "collapse is persisted for the transform section");
  console.log(JSON.stringify({ passed: ["sticky computed style", "header pinned after scroll", "collapse aria-expanded"], scrollTop: 60 }));
});
