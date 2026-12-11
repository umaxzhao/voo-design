// A selected gradient shows its endpoint and midpoint handles without opening
// the fill panel; dragging either edits the paint and one undo restores it.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, tool }) => {
  page.setDefaultTimeout(60000);
  await page.addInitScript(() => localStorage.setItem("ciw.locale", JSON.stringify("en")));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.waitForFunction(() => !!window.__vooEditor, null, { timeout: 90000 });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off",
    null,
    { timeout: 90000 },
  );
  await page.waitForTimeout(400);

  const created = await tool("create_shape", { kind: "rect", x: 200, y: 150, width: 240, height: 160, fill: "#ff0000" });
  const id = created.layerId;
  const fill = "linear-gradient(135deg, #ff0000 0%, #0000ff 100%)";
  await page.evaluate(({ id, fill }) => {
    const editor = window.__vooEditor;
    editor.selectExactly([id]);
    editor.updateNode(id, { fill });
  }, { id, fill });
  await page.waitForTimeout(200);

  const geometry = () =>
    page.evaluate(async (id) => {
      const editor = window.__vooEditor;
      const node = editor.getNode(id);
      const { parseGradient } = await import("/src/canvas/color_picker/gradient_fill.js");
      const { gradientLineGeometry, gradientControlGrab } = await import("/src/canvas/editor/editor_pointer_gradient.js");
      const { line } = gradientLineGeometry(node, parseGradient(node.fill));
      const midpoint = { x: (line.startX + line.endX) / 2, y: (line.startY + line.endY) / 2 };
      const start = editor.toScreenPoint(line.startX, line.startY);
      const end = editor.toScreenPoint(line.endX, line.endY);
      const middle = editor.toScreenPoint(midpoint.x, midpoint.y);
      return {
        fill: node.fill,
        startX: line.startX,
        startY: line.startY,
        start,
        end,
        middle,
        midpointGrab: gradientControlGrab(node, midpoint, 10)?.kind ?? null,
      };
    }, id);

  const drag = async (from, dx, dy) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  };

  const initial = await geometry();
  assert.equal(initial.midpointGrab, "gradientLine", "the midpoint is a grab target");

  await drag(initial.end, 80, 60);
  const angled = await geometry();
  assert.notEqual(angled.fill, initial.fill, "dragging the endpoint changes the gradient");
  assert.notEqual(angled.startX, initial.startX, "the angle/line changed");

  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(200);
  assert.equal((await geometry()).fill, initial.fill, "one undo restores the endpoint drag");

  const beforeMove = await geometry();
  await drag(beforeMove.middle, 30, 20);
  const moved = await geometry();
  assert.notEqual(moved.fill, beforeMove.fill, "dragging the midpoint changes the gradient");
  assert.notEqual(moved.startX, beforeMove.startX, "the midpoint drag moves the gradient position");

  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(200);
  assert.equal((await geometry()).fill, beforeMove.fill, "one undo restores the midpoint drag");

  console.log("PASS: endpoint and midpoint gradient handles drag and undo without opening the fill panel");
});
