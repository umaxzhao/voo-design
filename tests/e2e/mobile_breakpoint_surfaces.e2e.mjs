// The welcome dashboard, comments panel and contextual quickbar share the
// 768px mobile cutoff: verify each surface at 640/641/767/768 so the boundary
// cannot drift back to a second breakpoint.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

for (const width of [640, 641, 767, 768]) {
  await withEditorBrowser(async ({ page }) => {
    await page.evaluate(() => {
      const editor = window.__vooEditor;
      editor.setDoc({
        ...editor.getDocument(),
        isCanvasRoot: true,
        nodes: [{ id: "surface-rect", kind: "rect", visible: true, x: 40, y: 40, width: 120, height: 80, fill: "#ff5a1f", name: "Surface Rect" }],
      });
      editor.selectExactly(["surface-rect"]);
    });
    await page.waitForTimeout(500);

    // Quickbar: the mobile portal keeps the contextual taskbar in the zoom overlay.
    const quickbar = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="editor-contextual-taskbar"]');
      return { exists: Boolean(bar), inZoom: Boolean(bar?.closest('[data-testid="editor-zoom-position"]')) };
    });
    assert.ok(quickbar.exists, `${width}px: no contextual quickbar`);
    assert.ok(quickbar.inZoom, `${width}px: quickbar is not portalled into the zoom overlay`);

    // Comments: narrow is now the modal dialog at every width up to 768.
    await page.locator('[data-testid="editor-comments-toggle"]').click();
    await page.waitForTimeout(400);
    const comments = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="editor-comments-panel"]');
      return panel ? { role: panel.getAttribute("role"), modal: panel.getAttribute("aria-modal") } : null;
    });
    assert.equal(comments?.role, "dialog", `${width}px: comments panel is not a dialog`);
    assert.equal(comments?.modal, "true", `${width}px: comments panel is not modal`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // Welcome: the mobile welcome layout applies and the page does not overflow.
    await page.locator('.app-title-brand-row > button').first().click();
    await page.waitForTimeout(500);
    const welcome = await page.evaluate(() => {
      const dashboard = document.querySelector(".welcome-dashboard");
      if (!dashboard) return null;
      return {
        borderRadius: getComputedStyle(dashboard).borderRadius,
        sidebarToggle: Boolean(document.querySelector('[data-testid="welcome-sidebar-toggle"]')),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
      };
    });
    assert.ok(welcome, `${width}px: welcome dashboard did not open`);
    assert.equal(welcome.borderRadius, "0px", `${width}px: welcome is not using the mobile layout`);
    assert.ok(welcome.sidebarToggle, `${width}px: welcome sidebar toggle is missing`);
    assert.ok(welcome.scrollWidth <= welcome.innerWidth, `${width}px: welcome overflows: ${JSON.stringify(welcome)}`);

    console.log(JSON.stringify({
      width,
      quickbar,
      comments,
      welcome: { borderRadius: welcome.borderRadius, sidebarToggle: welcome.sidebarToggle },
      passed: ["quickbar portalled", "comments modal", "welcome mobile layout", "no horizontal overflow"],
    }));
  }, { viewport: { width, height: 1024 }, hasTouch: true, isMobile: true });
}
