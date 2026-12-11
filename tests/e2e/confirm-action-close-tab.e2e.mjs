// Native close-tab menu action uses the in-app confirmAction dialog.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const info = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const setting = await import("/src/canvas/use_editor_setting.js");
    await setting.updateEditorSetting(setting.EDITOR_AUTOSAVE_SETTING, false);
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    await tools.executeCanvasTool("create_shape", { kind: "rect", x: 5, y: 5, width: 10, height: 10, fill: "#ff0000" });
    document.querySelector('[data-testid="editor-pages"]')?.focus();
    return { active: useDesignStore.getState().activeDocumentId ?? null, autoSave: setting.isEditorAutoSaveEnabled() };
  });
  console.log(JSON.stringify(info));
  if (!info.active) throw new Error("No active document");
  if (info.autoSave) throw new Error("Autosave is still enabled");
  const liveActive = () => page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    return useDesignStore.getState().activeDocumentId ?? null;
  });

  await page.evaluate(() => window.__menuAction?.("file:closeTab"));
  await page.waitForTimeout(300);
  const dialog = page.getByTestId("confirm-close-tab");
  if (!(await dialog.isVisible())) throw new Error("Close-tab confirm did not open");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  if (await dialog.count()) throw new Error("Escape did not close the confirm");
  if (!(await liveActive())) throw new Error("Escape closed the tab");
  const returned = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  if (returned !== "editor-pages") throw new Error(`Focus did not return to the stage: ${returned}`);

  await page.evaluate(() => window.__menuAction?.("file:closeTab"));
  await page.waitForTimeout(300);
  await page.getByTestId("confirm-close-tab-confirm").click();
  await page.waitForTimeout(500);
  if (await liveActive()) throw new Error("Confirm did not close the tab");
  console.log("close tab confirm e2e passed");
}, {
  preparePage: async (page) => page.addInitScript(() => {
    window.electronAPI = {
      ...(window.electronAPI || {}),
      onMenuAction: (callback) => { window.__menuAction = callback; return () => {}; },
    };
  }),
});
