import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, tool }) => {
  const id = await page.evaluate(async () => {
    const { createGroupNode, createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const engine = window.__vooEditor;
    const frame = { ...createGroupNode({ x: 10, y: 10, width: 360, height: 260 }), id: "slider-frame", isFrame: true };
    const shape = { ...createRectNode({ x: 30, y: 40, width: 120, height: 80, fill: "#ff0000" }), name: "Slider target", parentId: frame.id };
    engine.setDoc({ ...engine.getDocument(), isCanvasRoot: true, nodes: [frame, shape] });
    engine.selectExactly([shape.id]);
    engine.setTool("select");
    engine.commitEditorDocument();
    return shape.id;
  });
  const panel = page.getByTestId("editor-properties-panel");
  const range = panel.getByRole("slider", { name: "Opacity", exact: true });
  const number = panel.getByRole("spinbutton", { name: "Opacity", exact: true });
  await number.waitFor();
  assert.equal(await range.count(), 1, "the existing opacity input needs a separate slider");
  await range.scrollIntoViewIfNeeded();
  const track = await range.boundingBox();
  const field = await number.boundingBox();
  assert.ok(track.width > field.width && track.x + track.width < field.x, "wide track appears left of the numeric input");
  const waitOpacity = (percent) => page.waitForFunction(({ id, percent }) =>
    Math.round((window.__vooEditor.getNode(id).opacity ?? 1) * 100) === percent, { id, percent });
  await number.fill("41");
  await number.press("Enter");
  await waitOpacity(41);
  assert.equal(await range.inputValue(), "41");
  const waitNumber = (percent) => page.waitForFunction((percent) =>
    document.querySelector('input[role=spinbutton][aria-label="Opacity"]').value === String(percent), percent);
  await range.press("ArrowRight");
  await waitOpacity(42);
  await waitNumber(42);

  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width * 0.42, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.78, y, { steps: 6 });
  const preview = Number(await range.inputValue());
  assert.ok(preview > 60, "the drag previews changes before release");
  await waitNumber(preview);
  await page.mouse.up();
  await tool("undo");
  await waitOpacity(42);
  await page.waitForFunction(() => document.querySelector('input[type=range][aria-label="Opacity"]').value === "42");
  await tool("redo");
  await waitOpacity(preview);

  await range.evaluate((input) => input.addEventListener("pointerdown", (event) => {
    input.dataset.testPointer = String(event.pointerId);
  }, { once: true }));
  await page.mouse.move(track.x + track.width * 0.30, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.15, y, { steps: 3 });
  assert.notEqual(await range.inputValue(), String(preview));
  await range.evaluate((input) => input.dispatchEvent(new PointerEvent("pointercancel", {
    bubbles: true, pointerId: Number(input.dataset.testPointer),
  })));
  await page.mouse.up();
  await waitOpacity(preview);
  await waitNumber(preview);
  await number.fill("34");
  await number.press("Escape");
  await waitNumber(preview);
  await waitOpacity(preview);
  assert.equal(await range.inputValue(), String(preview));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("mobile-tools-toggle").click({ timeout: 5000 });
  const mobile = page.getByTestId("mobile-edit-properties");
  const mobileRange = mobile.getByRole("slider", { name: "Opacity", exact: true });
  const mobileNumber = mobile.getByRole("spinbutton", { name: "Opacity", exact: true });
  await mobileRange.scrollIntoViewIfNeeded({ timeout: 5000 });
  const narrowTrack = await mobileRange.boundingBox();
  const narrowField = await mobileNumber.boundingBox();
  assert.ok(narrowTrack.width > narrowField.width * 1.5 && narrowTrack.x + narrowTrack.width < narrowField.x);
  await mobileNumber.fill("37");
  await mobileNumber.press("Enter");
  await waitOpacity(37);
  await page.waitForFunction(() => document.querySelector('[data-testid="mobile-edit-properties"] input[type=range]').value === "37");
  // Reopening the sheet must show the committed value, not a stale snapshot.
  await page.keyboard.press("Escape");
  await page.getByTestId("mobile-tools-toggle").click({ timeout: 5000 });
  await mobileRange.waitFor({ timeout: 5000 });
  assert.equal(await mobileRange.inputValue(), "37", "reopened mobile sheet keeps the committed opacity");
  assert.equal(await mobileNumber.inputValue(), "37", "reopened mobile sheet keeps the numeric field in sync");
  // The sheet's fill swatch must still open the full gradient editor at 390px.
  await mobile.getByRole("button", { name: "Fill", exact: true }).click();
  const fillPicker = page.getByRole("dialog", { name: "Fill", exact: true });
  await fillPicker.waitFor({ timeout: 5000 });
  await fillPicker.getByTestId("picker-paint-type-gradient").click();
  await fillPicker.getByRole("button", { name: "Linear", exact: true }).waitFor({ timeout: 5000 });
  assert.ok(await fillPicker.locator("[data-stop-handle]").count() >= 2, "the gradient control keeps its stops at 390px");
  await page.keyboard.press("Escape");
  await fillPicker.waitFor({ state: "detached" });
  console.log(`PASS mobile opacity range ${Math.round(narrowTrack.width)}px and input ${Math.round(narrowField.width)}px at 390px`);
  console.log(`PASS opacity range ${Math.round(track.width)}px and input ${Math.round(field.width)}px; pointer preview, input sync, keyboard, single undo/redo and cancellation`);
});
