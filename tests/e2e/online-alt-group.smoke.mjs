// Live editor smoke for the Alt-drag Group contract. Set VOO_SMOKE_URL (for
// example https://voo.run/editor/) to run it; without a URL it reports skip.
import { chromium } from "playwright";
import { runAltGroupCopyScenario } from "./editor-camera-driver.mjs";

const url = process.env.VOO_SMOKE_URL;
if (!url) {
  console.log("online-alt-group: skipped (set VOO_SMOKE_URL)");
  process.exit(0);
}

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.waitForTimeout(1500);
  const result = await runAltGroupCopyScenario(page);
  if (errors.length) throw new Error(errors.join(" | "));
  console.log(JSON.stringify({ url, passed: ["camera set before drag", "Alt Group copy", "copy selected", "one undo"], ...result }));
} finally {
  await browser.close();
}
