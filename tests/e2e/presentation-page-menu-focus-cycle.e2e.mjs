// Full keyboard cycle of the presentation page menu: initial focus, arrow
// wrapping, Home/End, Tab exit and Escape focus return.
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

  const items = () => page.evaluate(() =>
    [...document.querySelectorAll('[role="menuitem"]')].map((node) => node.innerText.trim()));
  const enabledItems = () => page.evaluate(() =>
    [...document.querySelectorAll('[role="menuitem"]:not(:disabled)')].map((node) => node.innerText.trim()));
  const active = () => page.evaluate(() =>
    document.activeElement?.innerText?.trim() || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName);
  const openMenu = async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await page.evaluate(() => {
        const trigger = document.querySelector('button[aria-label="Page actions"]');
        trigger?.focus();
        trigger?.click();
      });
      await page.waitForTimeout(300);
      if (await page.locator('[role="menu"]').isVisible().catch(() => false)) return;
    }
    throw new Error("Menu did not open");
  };

  await openMenu();
  const all = await items();
  const enabled = await enabledItems();
  if (all.length !== 7) throw new Error(`Expected 7 items, got ${all.length}`);
  if (enabled.length < 2) throw new Error(`Expected at least 2 enabled items, got ${enabled.length}`);
  const log = { first: await active() };
  if (log.first !== all[0]) throw new Error(`Initial focus is not the first item: ${log.first}`);

  await page.keyboard.press("ArrowUp");
  log.arrowUpFromFirst = await active();
  await page.keyboard.press("ArrowDown");
  log.arrowDownBack = await active();
  await page.keyboard.press("End");
  log.end = await active();
  await page.keyboard.press("ArrowDown");
  log.arrowDownFromLast = await active();
  await page.keyboard.press("Home");
  log.home = await active();
  console.log(JSON.stringify({ all, enabled, log }));
  if (log.arrowUpFromFirst !== enabled[enabled.length - 1]) throw new Error("ArrowUp did not wrap to the last item");
  if (log.arrowDownBack !== all[0]) throw new Error("ArrowDown did not return to the first item");
  if (log.end !== enabled[enabled.length - 1]) throw new Error("End did not focus the last item");
  if (log.arrowDownFromLast !== all[0]) throw new Error("ArrowDown did not wrap from the last item");
  if (log.home !== all[0]) throw new Error("Home did not focus the first item");

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const afterEscape = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="menu"]')),
    active: document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName,
  }));
  console.log("AFTER_ESCAPE", JSON.stringify(afterEscape));
  if (afterEscape.open) throw new Error("Escape did not close the menu");
  if (afterEscape.active !== "Page actions") throw new Error(`Escape did not return focus: ${afterEscape.active}`);

  await openMenu();
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  const afterTab = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="menu"]')),
    role: document.activeElement?.getAttribute("role"),
    active: document.activeElement?.getAttribute("aria-label") || document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName,
  }));
  console.log("AFTER_TAB", JSON.stringify(afterTab));
  if (afterTab.open) throw new Error("Tab did not close the menu");
  if (afterTab.role === "menuitem") throw new Error("Tab stayed inside the menu");
  if (!afterTab.active || afterTab.active === "BODY") throw new Error("Tab did not land on a page element");
  console.log("presentation page menu focus cycle e2e passed");
}, { mcpLink: false, openDocument: false });
