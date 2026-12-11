// Tab-strip close button uses the in-app confirmAction dialog.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const setting = await import("/src/canvas/use_editor_setting.js");
    await setting.updateEditorSetting(setting.EDITOR_AUTOSAVE_SETTING, false);
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    await tools.executeCanvasTool("create_shape", { kind: "rect", x: 5, y: 5, width: 10, height: 10, fill: "#ff0000" });
    document.querySelector('[data-testid="editor-pages"]')?.focus();
  });
  await page.waitForTimeout(300);
  const liveActive = () => page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    return useDesignStore.getState().activeDocumentId ?? null;
  });
  const closeButton = page.locator('button[aria-label*="Close"], button[aria-label*="关闭"]').first();
  const closeName = await closeButton.getAttribute("aria-label");
  await closeButton.click();
  await page.waitForTimeout(300);
  const dialog = page.getByTestId("confirm-close-tab");
  if (!(await dialog.isVisible())) throw new Error("Tab-close confirm did not open");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  if (await dialog.count()) throw new Error("Escape did not close the confirm");
  if (!(await liveActive())) throw new Error("Escape closed the tab");
  const returned = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  if (returned !== closeName) throw new Error(`Focus did not return to the close button: ${returned}`);

  await closeButton.click();
  await page.waitForTimeout(300);
  await page.getByTestId("confirm-close-tab-confirm").click();
  await page.waitForTimeout(500);
  if (await liveActive()) throw new Error("Confirm did not close the tab");
  console.log("tab close confirm e2e passed");
});
