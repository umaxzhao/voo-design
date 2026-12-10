import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const drop = (worldPoint, name = "drop.png") => page.evaluate(async ({ worldPoint, name }) => {
    const e = window.__vooEditor;
    const canvas = document.createElement("canvas");
    canvas.width = 20; canvas.height = 10;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#00ff00"; ctx.fillRect(0, 0, 20, 10);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const file = new File([blob], name, { type: "image/png" });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    const screen = e.toScreenPoint(worldPoint.x, worldPoint.y);
    const stage = document.querySelector('[data-ui-guide="artwork"]');
    stage.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX: screen.x, clientY: screen.y, dataTransfer }));
    const before = e.getDocument().nodes.length;
    return { before, screen };
  }, { worldPoint, name });
  const waitForCount = (count) => page.waitForFunction((n) => window.__vooEditor.getDocument().nodes.length >= n, count, { timeout: 10000 });

  const emptyDrop = await drop({ x: 220, y: 160 });
  await waitForCount(emptyDrop.before + 1);
  const emptyNode = await page.evaluate(() => {
    const nodes = window.__vooEditor.getDocument().nodes;
    const n = nodes[nodes.length - 1];
    return { x: Math.round(n.x), y: Math.round(n.y), width: n.width, height: n.height, kind: n.kind };
  });

  const existingBefore = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);
  const existingDrop = await drop({ x: 480, y: 320 }, "second.png");
  await waitForCount(existingDrop.before + 1);
  const existingNode = await page.evaluate(() => {
    const nodes = window.__vooEditor.getDocument().nodes;
    const n = nodes[nodes.length - 1];
    return { x: Math.round(n.x), y: Math.round(n.y), width: n.width, height: n.height, count: nodes.length };
  });

  const textBefore = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);
  await page.evaluate(async () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    const screen = window.__vooEditor.toScreenPoint(300, 300);
    document.querySelector('[data-ui-guide="artwork"]').dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX: screen.x, clientY: screen.y, dataTransfer }));
  });
  await page.waitForTimeout(400);
  const textAfter = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);

  console.log(JSON.stringify({ emptyNode, existingNode, existingBefore, textBefore, textAfter }));
  assert.equal(emptyNode.kind, "image");
  assert.equal(emptyNode.x + emptyNode.width / 2, 220, "the empty-document drop centers on the pointer x");
  assert.equal(emptyNode.y + emptyNode.height / 2, 160, "the empty-document drop centers on the pointer y");
  assert.equal(existingNode.x + 10, 480, "the drop with existing content centers on x");
  assert.equal(existingNode.y + 5, 320, "the drop with existing content centers on y");
  assert.equal(existingNode.count, existingBefore + 1, "only one image is added");
  assert.equal(textAfter, textBefore, "an unsupported file adds nothing");
});
