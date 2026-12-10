// Background isolation is applied per menu instance and always restored.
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

  const state = () => page.evaluate(() => ({
    menus: document.querySelectorAll('[role="menu"]').length,
    isolated: [...document.body.children].filter((node) => node.getAttribute("role") !== "menu").every((node) => node.inert && node.getAttribute("aria-hidden") === "true"),
    anyInert: [...document.body.children].some((node) => node.inert || node.getAttribute("aria-hidden") === "true"),
  }));

  // TopBarMenuPopover has a single production instance (the presentation
  // page menu), so verify two open/close cycles with different dismiss paths.
  const results = [];
  const trigger = page.locator('button[aria-label="Page actions"]').first();
  if (!(await trigger.count())) throw new Error("Page actions trigger missing");
  for (let index = 0; index < 2; index += 1) {
    let opened = false;
    for (let attempt = 0; attempt < 4 && !opened; attempt += 1) {
      await trigger.evaluate((node) => { node.focus(); node.click(); });
      await page.waitForTimeout(400);
      opened = (await state()).menus > 0;
    }
    if (!opened) throw new Error(`Menu ${index} did not open`);
    const open = await state();
    if (!open.isolated) throw new Error(`Menu ${index} did not isolate the background`);
    if (index === 0) {
      await page.keyboard.press("Escape");
    } else {
      await page.mouse.click(5, 5);
    }
    await page.waitForTimeout(400);
    const closed = await state();
    if (closed.menus !== 0) throw new Error(`Menu ${index} did not close`);
    if (closed.anyInert) throw new Error(`Menu ${index} left inert/aria-hidden behind`);
    results.push({ index, open, closed });
  }
  console.log(JSON.stringify(results));
  console.log("top bar menu isolation e2e passed");
}, { mcpLink: false, openDocument: false });
