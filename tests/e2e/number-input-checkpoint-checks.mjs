import assert from "node:assert/strict";

/** Exercise the real field when commit and undo share one React publication. */
export async function verifyNumberInputCheckpoint(page) {
  await page.evaluate(async () => {
    const { mountNumberCheckpoint } = await import("/tests/e2e/inspector-audit-panel.mjs");
    mountNumberCheckpoint();
  });
  try {
    const input = page.getByRole("spinbutton", { name: "Checkpoint value", exact: true });
    await input.fill("30");
    assert.equal(await input.inputValue(), "30");
    await input.press("Enter");
    assert.deepEqual(await page.evaluate(() => window.__numberCheckpoint), { value: 0, commits: [30] });
    await page.waitForFunction(() => document.querySelector("#number-checkpoint-host input")?.value === "0");
    await input.fill("12");
    assert.equal(await input.inputValue(), "12");
    await input.press("Escape");
    assert.equal(await input.inputValue(), "0");
    assert.deepEqual(await page.evaluate(() => window.__numberCheckpoint), { value: 0, commits: [30] });
    await input.fill("25");
    await input.blur();
    await page.waitForFunction(() => document.querySelector("#number-checkpoint-host input")?.value === "0");
    assert.deepEqual(await page.evaluate(() => window.__numberCheckpoint), { value: 0, commits: [30, 25] });

    const box = await input.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const nativeDragAllowed = () => input.evaluate(field =>
      field.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true })));
    assert.equal(await nativeDragAllowed(), true, "idle fields leave native drag events alone");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 7.5, y);
    assert.equal(await nativeDragAllowed(), false, "selected text must not hand the active numeric scrub to HTML drag-and-drop");
    await page.mouse.move(x + 30, y, { steps: 3 });
    assert.equal(await input.inputValue(), "20", "dragging the digits previews the new value");
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector("#number-checkpoint-host input")?.value === "0");
    assert.deepEqual(await page.evaluate(() => window.__numberCheckpoint), { value: 0, commits: [30, 25, 20] });

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 15, y, { steps: 4 });
    assert.equal(await input.inputValue(), "-10");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal(await input.inputValue(), "0");
    assert.deepEqual(await page.evaluate(() => window.__numberCheckpoint), { value: 0, commits: [30, 25, 20] });
  } finally {
    await page.evaluate(() => {
      window.__numberCheckpointRoot.unmount();
      document.getElementById("number-checkpoint-host").remove();
      delete window.__numberCheckpointRoot;
      delete window.__numberCheckpoint;
    });
  }
}

/** Drag the number itself, including fields that apply an engine command on release. */
export async function verifyPanelNumberDrags(page) {
  const id = await page.evaluate(async () => {
    const { createEllipseNode } = await import("/src/canvas/editor/scene_model.js");
    const node = createEllipseNode({ x: 100, y: 90, width: 80, height: 70 });
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), nodes: [node] });
    e.selectExactly([node.id]);
    return node.id;
  });
  const drag = async (field, dx) => {
    await field.scrollIntoViewIfNeeded();
    const box = await field.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 6 }); await page.mouse.up();
  };
  const inspector = page.getByTestId("editor-properties-panel");
  const layers = page.getByTestId("editor-layers-panel");
  for (const [field, key, before, after, dx] of [
    [inspector.getByRole("spinbutton", { name: "X", exact: true }), "x", 100, 120, 30],
    [layers.getByRole("spinbutton", { name: "Opacity", exact: true }), "opacity", 1, 0.8, -30],
    [inspector.getByRole("spinbutton", { name: "Inner radius ratio", exact: true }), "arcInnerRadius", 0, 0.2, 30],
  ]) {
    await drag(field, dx);
    await page.waitForFunction(([id, key, expected]) => window.__vooEditor.getNode(id)[key] === expected, [id, key, after], { timeout: 4000 });
    await page.evaluate(() => window.__vooEditor.undo());
    await page.waitForFunction(([id, key, expected]) => (window.__vooEditor.getNode(id)[key] ?? expected) === expected, [id, key, before]);
  }
}
