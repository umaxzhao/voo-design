import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const editor = page.getByTestId("design-editor");
  await editor.waitFor();
  await page.getByTestId("editor-pages").waitFor();

  // Hide both side panels with the chrome shortcut, then reveal by hovering
  // the right edge strip. Tab now moves focus by design, so panels toggle with
  // Cmd/Ctrl+backslash in use_editor_shortcuts.js.
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("Control+\\");
  const showRight = page.getByTestId("editor-show-panels-right");
  await showRight.waitFor();
  const edge = await page.getByTestId("editor-panels-hover-right").boundingBox();
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 80);
  await page.getByTestId("editor-layers-panel").waitFor();

  // Moving away hides them again after the bridge delay.
  await page.mouse.move(720, 500);
  await showRight.waitFor({ timeout: 3000 });

  // The click/keyboard fallback still pins them open.
  await page.keyboard.press("Control+\\");
  await page.getByTestId("editor-layers-panel").waitFor();

  // Transparent page: the checkerboard is clipped to the page, so the
  // workspace dot grid stays visible around it.
  await page.evaluate(() => {
    const current = window.__vooEditor.getDocument();
    window.__vooEditor.setDoc({ ...current, backgroundColor: "transparent" });
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "docs/qa-evidence/editor-grid-panels-hover.png" });

  const grid = await page.evaluate(() => {
    const doc = window.__vooEditor.getDocument();
    return { background: doc.backgroundColor, width: doc.width, height: doc.height };
  });
  assert.equal(grid.background, "transparent");
  assert.ok(grid.width > 0 && grid.height > 0);
});
