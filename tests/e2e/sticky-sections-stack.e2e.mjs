import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 460 });
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 120, height: 80, fill: "#ff0000" }), id: "target", name: "Target",
        effects: {
          shadow: { enabled: true, color: "#000000", blur: 8, offsetX: 2, offsetY: 2, opacity: 50 },
          innerShadow: { enabled: true, color: "#000000", blur: 8, offsetX: 2, offsetY: 2, spread: 0, opacity: 50 },
          bevel: { enabled: true, depth: 50, size: 6, angle: 120 },
          satin: { enabled: true, color: "#000000", blur: 8, distance: 5, angle: 120, opacity: 50 },
        } },
    ] });
    e.selectExactly(["target"]);
  });
  await page.waitForTimeout(400);
  const scan = await page.evaluate(() => {
    const scroller = [...document.querySelectorAll('[data-testid="editor-properties-panel"] *')].find((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 40);
    if (!scroller) throw new Error("no scroller");
    const headers = [...scroller.querySelectorAll("[data-inspector-section]")].map((section) => section.firstElementChild).filter(Boolean);
    const scrollerTop = scroller.getBoundingClientRect().top;
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    let overlaps = 0, maxAtTop = 0, laterWins = true;
    for (let top = 0; top <= maxScroll; top += 8) {
      scroller.scrollTop = top;
      const atTop = headers.filter((header) => {
        const rect = header.getBoundingClientRect();
        return rect.top <= scrollerTop + 1 && rect.bottom > scrollerTop + 1;
      });
      maxAtTop = Math.max(maxAtTop, atTop.length);
      if (atTop.length > 1) {
        overlaps += 1;
        const hit = document.elementFromPoint(atTop[0].getBoundingClientRect().left + 16, scrollerTop + 4);
        if (!atTop.at(-1).contains(hit)) laterWins = false;
      }
    }
    scroller.scrollTop = 0;
    return { headers: headers.length, overlaps, maxAtTop, laterWins, maxScroll };
  });
  assert.ok(scan.maxAtTop <= 2, `at most two headers can meet the top line: ${JSON.stringify(scan)}`);
  if (scan.overlaps > 0) assert.equal(scan.laterWins, true, `later header must win stacking: ${JSON.stringify(scan)}`);
  console.log(JSON.stringify({ passed: ["stack scan", "later header wins when overlapping"], ...scan }));
});
