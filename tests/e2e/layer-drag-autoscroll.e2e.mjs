import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const POINTER = { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", isPrimary: true };

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    for (let i = 0; i < 220; i += 1) {
      const n = e.addRectAt({ x: 20 + (i % 20) * 30, y: 20 + Math.floor(i / 20) * 30 });
      e.updateNode(n.id, { width: 20, height: 20, name: `Layer-${String(i).padStart(3, "0")}` });
    }
  });
  await page.waitForTimeout(1200);

  const drag = async (rowIndex, edge, holdMs) => {
    const start = await page.evaluate(({ rowIndex, POINTER, edge }) => {
      const list = document.querySelector('[data-layers-list]');
      const rows = [...list.querySelectorAll('[data-layer-row-id]')];
      const row = rows[Math.min(rowIndex, rows.length - 1)];
      const body = row.querySelector(':scope > div') ?? row;
      const rect = body.getBoundingClientRect();
      const lr = list.getBoundingClientRect();
      body.dispatchEvent(new PointerEvent('pointerdown', { ...POINTER, clientX: rect.x + 5, clientY: rect.y + rect.height / 2 }));
      window.dispatchEvent(new PointerEvent('pointermove', { ...POINTER, clientX: rect.x + 5, clientY: rect.y + rect.height / 2 + 12 }));
      return {
        id: row.getAttribute('data-layer-row-id'),
        scroll: list.scrollTop,
        x: lr.x + 60,
        y: edge === 'top' ? lr.y - 10 : lr.y + lr.height + 10,
      };
    }, { rowIndex, POINTER, edge });
    await page.evaluate(({ x, y, POINTER }) => {
      window.dispatchEvent(new PointerEvent('pointermove', { ...POINTER, clientX: x, clientY: y }));
    }, { x: start.x, y: start.y, POINTER });
    await page.waitForTimeout(holdMs);
    const scroll = await page.evaluate(() => document.querySelector('[data-layers-list]').scrollTop);
    await page.evaluate((POINTER) => {
      window.dispatchEvent(new PointerEvent('pointerup', { ...POINTER, buttons: 0 }));
    }, POINTER);
    await page.waitForTimeout(300);
    const end = await page.evaluate((id) => {
      const e = window.__vooEditor;
      const clipTo = e.getNode(id)?.clipTo ?? null;
      return {
        index: e.getDocument().nodes.findIndex((n) => n.id === id),
        clipTo,
        clipIndex: clipTo ? e.getDocument().nodes.findIndex((n) => n.id === clipTo) : null,
        count: e.getDocument().nodes.length,
      };
    }, start.id);
    return { startScroll: start.scroll, scroll, end };
  };

  const rowHeight = await page.evaluate(() => document.querySelector('[data-layer-row-id]').getBoundingClientRect().height);
  const expectedIndex = (scroll) => Math.max(0, Math.min(219, 219 - Math.round(scroll / rowHeight)));
  const down = await drag(0, 'bottom', 4000);
  const up = await drag(10, 'top', 4000);
  console.log(JSON.stringify({ rowHeight, down, up, downExpected: expectedIndex(down.scroll), upExpected: expectedIndex(up.scroll) }));
  assert.ok(down.scroll > down.startScroll + 500, "dragging to the bottom edge scrolls down");
  const downLanded = down.end.clipTo ? down.end.clipIndex : down.end.index;
  assert.ok(Math.abs(downLanded - expectedIndex(down.scroll)) <= 20, "the layer lands in the scrolled region");
  assert.equal(down.end.count, 220);
  assert.ok(up.scroll < down.scroll - 500, "dragging to the top edge scrolls back up");
  const upLanded = up.end.clipTo ? up.end.clipIndex : up.end.index;
  assert.ok(Math.abs(upLanded - expectedIndex(up.scroll)) <= 20, "the second drop matches too");
  assert.equal(up.end.count, 220);
});
