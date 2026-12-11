// At 320px the agent suggestion strip scrolls horizontally by design;
// focusing the last chip must scroll it into view (no page-level overflow).
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const bytes = fs.readFileSync(new URL("../../docs/examples/form-poster.voo", import.meta.url));

await withEditorBrowser(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(async ({ b64, name }) => {
    const binary = atob(b64);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const mod = await import("/src/canvas/store/open-project.js");
    await mod.openVooProject({ fileOrPath: new File([data], name) });
  }, { b64: bytes.toString("base64"), name: "form-poster.voo" });
  await page.waitForSelector('[data-testid="agent-panel"]', { timeout: 20_000, state: "attached" });
  await page.waitForTimeout(600);

  const ul = page.locator('[data-testid="agent-panel"] ul').first();
  const chips = ul.locator("button");
  const count = await chips.count();
  if (count < 2) throw new Error(`Expected suggestion chips, found ${count}`);

  const before = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="agent-panel"] ul');
    const items = [...list.querySelectorAll("button")];
    const box = list.getBoundingClientRect();
    const last = items[items.length - 1].getBoundingClientRect();
    return {
      viewport: innerWidth,
      docScroll: document.documentElement.scrollWidth,
      container: { left: Math.round(box.left), right: Math.round(box.right), scrollWidth: list.scrollWidth, clientWidth: list.clientWidth },
      last: { left: Math.round(last.left), right: Math.round(last.right) },
      direction: getComputedStyle(list).flexDirection,
    };
  });
  console.log("BEFORE", JSON.stringify(before));
  if (before.viewport !== 320) throw new Error(`Viewport is not 320: ${before.viewport}`);
  if (before.docScroll > before.viewport + 1) throw new Error(`Page overflows horizontally: ${before.docScroll}`);
  if (before.direction !== "row") throw new Error(`Suggestion strip is not the mobile row: ${before.direction}`);
  if (before.container.scrollWidth <= before.container.clientWidth) throw new Error("Suggestion strip is not horizontally scrollable at 320px");

  // Keyboard-equivalent focus: the strip must scroll the chip into view.
  await chips.nth(count - 1).focus();
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="agent-panel"] ul');
    const items = [...list.querySelectorAll("button")];
    const focused = items.indexOf(document.activeElement);
    const box = list.getBoundingClientRect();
    const rect = document.activeElement?.getBoundingClientRect();
    return {
      focusedIndex: focused,
      scrollLeft: list.scrollLeft,
      container: { left: Math.round(box.left), right: Math.round(box.right) },
      chip: rect ? { left: Math.round(rect.left), right: Math.round(rect.right) } : null,
    };
  });
  console.log("AFTER", JSON.stringify(after));
  if (after.focusedIndex !== count - 1) throw new Error(`Last chip did not take focus: ${after.focusedIndex}`);
  if (after.scrollLeft <= 0) throw new Error("Strip did not scroll the focused chip into view");
  if (!after.chip || after.chip.left < after.container.left - 1 || after.chip.right > after.container.right + 1) {
    throw new Error(`Focused chip is not visible inside its strip: ${JSON.stringify(after)}`);
  }
  if (after.chip.right > 321) throw new Error(`Focused chip is outside the viewport: ${JSON.stringify(after.chip)}`);
  console.log("mobile suggestions focus e2e passed");
}, { mcpLink: false, openDocument: false });
