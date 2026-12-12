const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
(async () => {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9230");
  const page = browser.contexts().flatMap((context) => context.pages())[0];
  await page.waitForTimeout(4000);
  const onboarding = page.getByTestId("onboarding-guide-modal");
  if (await onboarding.count()) { await page.keyboard.press("Escape").catch(() => {}); if (await onboarding.count()) await onboarding.getByRole("button").first().click().catch(() => {}); }
  const runOnce = async (suffix) => {
    const stamp = Date.now();
    const goneName = `DeskGone-${suffix}-${stamp}.voo`;
    const keepName = `DeskKeep-${suffix}-${stamp}.voo`;
    const ids = await page.evaluate(async ({ goneName, keepName }) => {
      const { workspaceStorage } = await import("/src/services/workspace_storage.js");
      const { addRecentFile, syncRecentFile } = await import("/src/canvas/store/recent_files.js");
      const bytes = new TextEncoder().encode("{}");
      const gone = await workspaceStorage.writeFileBytes(goneName, bytes);
      const keep = await workspaceStorage.writeFileBytes(keepName, bytes);
      addRecentFile({ name: goneName, category: "web" });
      addRecentFile({ name: keepName, category: "web" });
      syncRecentFile(goneName, { id: gone.id });
      syncRecentFile(keepName, { id: keep.id });
      await workspaceStorage.deletePermanently(gone.id);
      window.dispatchEvent(new CustomEvent("voo:workspace-changed"));
      return { goneId: gone.id, keepId: keep.id };
    }, { goneName, keepName });
    const goneCard = page.getByRole("button", { name: goneName, exact: true }).first();
    const keepCard = page.getByRole("button", { name: keepName, exact: true }).first();
    await goneCard.waitFor({ timeout: 20000 });
    await keepCard.waitFor({ timeout: 20000 });
    await goneCard.click();
    await page.getByText(/no longer available|不可用/).first().waitFor({ timeout: 20000 });
    await goneCard.waitFor({ state: "detached", timeout: 20000 });
    const keepSurvived = (await keepCard.count()) === 1;
    const recentCleaned = await page.evaluate(async ({ goneName }) => { const { getRecentFiles } = await import("/src/canvas/store/recent_files.js"); return !getRecentFiles().some((item) => item.name === goneName); }, { goneName });
    await page.evaluate(async ({ keepName, keepId }) => { const { workspaceStorage } = await import("/src/services/workspace_storage.js"); const { removeRecentFile } = await import("/src/canvas/store/recent_files.js"); await workspaceStorage.deletePermanently(keepId); removeRecentFile(keepName); window.dispatchEvent(new CustomEvent("voo:workspace-changed")); }, { keepName, keepId: ids.keepId });
    return { goneName, keepName, removed: true, keepSurvived, recentCleaned };
  };
  const driver = await page.evaluate(() => ({ tauriWorkspace: typeof window.vooDesktop?.workspace, href: location.href }));
  const first = await runOnce("one");
  const second = await runOnce("two");
  const report = { driver, first, second };
  fs.mkdirSync("C:/Data/contention/desktop", { recursive: true });
  fs.writeFileSync("C:/Data/contention/desktop/prune.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
