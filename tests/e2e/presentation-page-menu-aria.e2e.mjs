// Page actions trigger: aria-expanded follows the menu state.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument } = await import("/src/canvas/editor/scene_doc_factory.js");
    const width = 600, height = 400;
    const pages = [], pageIds = [];
    for (let index = 0; index < 2; index += 1) {
      const id = `slide-${index + 1}`;
      pageIds.push(id);
      pages.push({ id, label: `slide ${index + 1}`, canvasType: "design", sceneDoc: createDocument(width, height, "#ffffff"), presentationOwnerId: "owner-1" });
    }
    const owner = { id: "owner-1", label: "deck", canvasType: "design", sceneDoc: createDocument(width, height, "#ffffff"), presentation: { version: 1, width, height, pageIds } };
    useDesignStore.getState().loadVooProject({
      vooData: { document: { version: 2, width, height, pages: [owner, ...pages], editingNodeId: pageIds[0] }, images: {} },
      fileName: "deck.voo",
    });
  });
  await page.waitForTimeout(900);
  const trigger = () => page.locator('button[aria-label="Page actions"]');
  const expanded = () => trigger().getAttribute("aria-expanded");
  if ((await expanded()) !== "false") throw new Error("Menu must start collapsed");
  let opened = false;
  for (let attempt = 0; attempt < 3 && !opened; attempt += 1) {
    await page.evaluate(() => {
      const button = document.querySelector('button[aria-label="Page actions"]');
      button?.focus();
      button?.click();
    });
    await page.waitForTimeout(300);
    opened = await page.locator('[role="menu"]').isVisible().catch(() => false);
  }
  if (!opened) throw new Error("Menu did not open");
  if ((await expanded()) !== "true") throw new Error("aria-expanded must be true while open");
  const isolation = await page.evaluate(() => {
    const background = [...document.body.children].filter((node) => node.getAttribute("role") !== "menu");
    const target = document.querySelector('[data-testid="editor-pages"] button:not([disabled])') || document.querySelector('[data-testid="editor-pages"]');
    target?.focus?.();
    return {
      allInert: background.every((node) => node.inert),
      allHidden: background.every((node) => node.getAttribute("aria-hidden") === "true"),
      focusEscaped: !target?.contains?.(document.activeElement),
    };
  });
  console.log("ISOLATION", JSON.stringify(isolation));
  if (!isolation.allInert || !isolation.allHidden) throw new Error("Background is not isolated while the menu is open");
  if (!isolation.focusEscaped) throw new Error("Background content is still focusable while the menu is open");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  if (await page.locator('[role="menu"]').isVisible().catch(() => false)) throw new Error("Escape did not close the menu");
  if ((await expanded()) !== "false") throw new Error("aria-expanded must be false after Escape");
  const focusAfter = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName);
  console.log("FOCUS_AFTER", focusAfter);
  if (focusAfter !== "Page actions") throw new Error(`Focus did not return to Page actions: ${focusAfter}`);
  const restored = await page.evaluate(() => ({
    backgroundInert: [...document.body.children].some((node) => node.inert || node.getAttribute("aria-hidden") === "true"),
  }));
  console.log("RESTORED", JSON.stringify(restored));
  if (restored.backgroundInert) throw new Error("Background isolation was not restored after Escape");
  console.log("presentation page menu aria e2e passed");
}, { mcpLink: false, openDocument: false });
