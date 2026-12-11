const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const HEVC = "http://192.168.3.153:8765/audio_only.m4a";
const VOO = "C:/Data/VOO-reference-study-20261206/docs/examples/form-poster.voo";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const log = { steps: [] };
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  const onboarding = page.getByTestId("onboarding-guide-modal");
  if (await onboarding.count()) { await page.keyboard.press("Escape").catch(() => {}); if (await onboarding.count()) await onboarding.getByRole("button").first().click().catch(() => {}); }
  if (!(await page.locator('[data-testid="design-editor"]').count())) {
    await page.locator('input[type=file]').first().setInputFiles(VOO).catch((error) => log.steps.push(`fileInput: ${error}`));
    await page.waitForTimeout(4000);
    if (!(await page.locator('[data-testid="design-editor"]').count())) {
      const tab = page.getByText(/form-poster/i).first();
      if (await tab.count()) await tab.click().catch((error) => log.steps.push(`tab: ${error}`));
    }
  }
  await page.locator('[data-testid="design-editor"]').waitFor({ timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__vooEditor), null, { timeout: 30000 });
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    const node = editor.addRectAt({ x: 40, y: 40 });
    editor.updateNode(node.id, { width: 120, height: 80, fill: "#ff0000" });
    editor.selectExactly([node.id]);
  });
  await page.waitForFunction(() => Boolean(window.__vooStoryboard), null, { timeout: 30000 });
  const added = await page.evaluate(async ({ hevc }) => window.__vooStoryboard.edit({ op: "add", videoUrl: hevc, duration: 4, width: 320, height: 180, text: "纯音频 镜头" }), { hevc: HEVC });
  log.shots = added.shots.length;
  const ai = page.getByTestId("editor-taskbar-ai-tools");
  if (await ai.count()) await ai.click();
  await page.waitForTimeout(500);
  const approve = page.locator('[data-testid^="storyboard-approve-shot-"]');
  for (let index = 0; index < await approve.count(); index += 1) await approve.nth(index).click();
  const render = page.getByTestId("storyboard-render");
  await render.waitFor({ timeout: 15000 });
  await render.click();
  const alert = page.locator('[role="alert"]').filter({ hasText: /H\.264|VP9|编码|codec/i }).first();
  await alert.waitFor({ timeout: 60000 });
  log.alertText = (await alert.innerText()).trim();
  fs.mkdirSync("C:/Data/contention/audio-ui", { recursive: true });
  await page.screenshot({ path: "C:/Data/contention/audio-ui/audio-ui.png", fullPage: false });
  const close = page.getByRole("button", { name: /关闭|Close/i }).first();
  if (await close.count()) await close.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  log.alertAfterClose = await alert.count();
  log.closed = log.alertAfterClose === 0;
  fs.writeFileSync("C:/Data/contention/audio-ui/log.json", JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
