// Menu uses roving tabindex: one tabbable item, Tab leaves and closes the menu.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument } = await import("/src/canvas/editor/scene_doc_factory.js");
    const pages = [], pageIds = [];
    for (let index = 0; index < 2; index += 1) {
      const id = `slide-${index + 1}`; pageIds.push(id);
      pages.push({ id, label: `slide ${index + 1}`, canvasType: "design", sceneDoc: createDocument(600, 400, "#ffffff"), presentationOwnerId: "owner-1" });
    }
    const owner = { id: "owner-1", label: "deck", canvasType: "design", sceneDoc: createDocument(600, 400, "#ffffff"), presentation: { version: 1, width: 600, height: 400, pageIds } };
    useDesignStore.getState().loadVooProject({ vooData: { document: { version: 2, width: 600, height: 400, pages: [owner, ...pages], editingNodeId: pageIds[0] }, images: {} }, fileName: "deck.voo" });
  });
  await page.waitForSelector('button[aria-label="Page actions"]', { timeout: 20_000, state: "attached" });
  await page.waitForTimeout(800);
  let opened = false;
  for (let attempt = 0; attempt < 6 && !opened; attempt += 1) {
    await page.evaluate(() => {
      const trigger = document.querySelector('button[aria-label="Page actions"]');
      trigger?.focus();
      trigger?.click();
    });
    await page.waitForTimeout(500);
    opened = await page.locator('[role="menu"]').isVisible().catch(() => false);
  }
  if (!opened) throw new Error("Menu did not open");
  const tabbable = () => page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.tabIndex));
  const initial = await tabbable();
  if (initial.filter((value) => value === 0).length !== 1 || initial.filter((value) => value === -1).length !== 6) {
    throw new Error(`Roving tabindex is wrong: ${JSON.stringify(initial)}`);
  }
  await page.keyboard.press("ArrowDown");
  const afterArrow = await tabbable();
  if (afterArrow.filter((value) => value === 0).length !== 1 || afterArrow[0] !== -1 || afterArrow[1] !== 0) {
    throw new Error(`Arrow did not move the roving index: ${JSON.stringify(afterArrow)}`);
  }
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  const afterTab = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="menu"]')),
    activeRole: document.activeElement?.getAttribute("role"),
    activeName: document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName,
  }));
  console.log(JSON.stringify({ initial, afterArrow, afterTab }));
  if (afterTab.open) throw new Error("Tab did not close the menu");
  if (afterTab.activeRole === "menuitem") throw new Error("Tab stayed inside the menu");
  if (!afterTab.activeName || afterTab.activeName === "BODY") throw new Error(`Tab did not land on a page element: ${JSON.stringify(afterTab)}`);
  console.log("presentation page menu roving e2e passed");
}, { mcpLink: false, openDocument: false });
