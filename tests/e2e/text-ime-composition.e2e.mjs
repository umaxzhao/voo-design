// IME composition in the canvas text overlay: intermediate CJK text stays in
// the textarea without reaching the layer, the caret stays where the IME put
// it, Escape during a composition cancels it instead of closing the session,
// and compositionend commits the final text.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createTextNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), width: 600, height: 400, isCanvasRoot: true, nodes: [
      { ...createTextNode({ x: 80, y: 80, text: "AB", fontSize: 24, fill: "#ffffff" }), id: "title", name: "title" },
    ] });
    e.selectExactly([]);
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 400, panY: 200 }, pendingArtboardFitId: null });
  });
  await page.waitForTimeout(300);
  const at = await page.evaluate(() => {
    const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    const doc = window.__vooEditor.getDocument();
    const node = window.__vooEditor.getNode("title");
    return { x: board.left + (node.x + node.width / 2) * board.width / doc.width, y: board.top + (node.y + node.height / 2) * board.height / doc.height };
  });
  await page.mouse.dblclick(at.x, at.y);
  const textarea = page.locator('textarea[aria-label="title"]');
  await textarea.waitFor({ state: "visible" });

  const writeComposition = (value, caret, composing) => textarea.evaluate((element, { value, caret, composing }) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(element, value);
    element.setSelectionRange(caret, caret);
    element.dispatchEvent(new InputEvent("input", {
      bubbles: true, data: value.slice(caret - 1, caret), inputType: "insertCompositionText", isComposing: composing,
    }));
  }, { value, caret, composing });

  await textarea.evaluate((element) => {
    element.focus(); element.setSelectionRange(1, 1);
    element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  });
  await writeComposition("A中B", 2, true);
  await page.waitForTimeout(100);
  const during = await page.evaluate(() => ({
    text: window.__vooEditor.getNode("title").text,
    editing: window.__vooEditor.getEditingTextId(),
    caret: document.querySelector('textarea[aria-label="title"]')?.selectionStart,
  }));
  // The overlay defers canvas updates while a composition is active
  // (738924b88): uncommitted pinyin must not reach the layer. It becomes the
  // final text once compositionend commits it.
  assert.equal(during.text, "AB", "uncommitted composition stays out of the layer");
  assert.equal(during.editing, "title");
  assert.equal(during.caret, 2, "caret stays after the composed character");

  // Escape while composing cancels the IME composition in the overlay
  // (738924b88) but must not close the edit session; the late
  // compositionend restores the pre-composition text.
  await textarea.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keydown", {
    bubbles: true, key: "Escape", keyCode: 229, isComposing: true,
  })));
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__vooEditor.getEditingTextId()), "title", "composition Escape does not end editing");

  await textarea.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "中" }));
  });
  await page.waitForTimeout(100);
  const cancelled = await page.evaluate(() => ({ text: window.__vooEditor.getNode("title").text, editing: window.__vooEditor.getEditingTextId() }));
  assert.equal(cancelled.text, "AB", "Escape-cancelled composition restores the pre-composition text");
  assert.equal(cancelled.editing, "title");

  // A clean composition commits its final text on compositionend.
  await textarea.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  });
  await writeComposition("A中B", 2, true);
  await page.waitForTimeout(100);
  const duringCommit = await page.evaluate(() => ({
    text: window.__vooEditor.getNode("title").text,
    editing: window.__vooEditor.getEditingTextId(),
    caret: document.querySelector('textarea[aria-label="title"]')?.selectionStart,
  }));
  assert.equal(duringCommit.text, "AB", "committing composition stays out of the layer until compositionend");
  assert.equal(duringCommit.caret, 2, "caret stays after the composed character");

  await textarea.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "中" }));
  });
  await page.waitForTimeout(100);
  const after = await page.evaluate(() => ({ text: window.__vooEditor.getNode("title").text, editing: window.__vooEditor.getEditingTextId() }));
  assert.equal(after.text, "A中B", "compositionend commits the composed text");
  assert.equal(after.editing, "title");
  await textarea.press("Escape");
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__vooEditor.getEditingTextId()), null);
  console.log(JSON.stringify({ passed: ["composition deferred", "caret", "composing Escape cancels", "compositionend commits"], during, cancelled, duringCommit, after }));
});
