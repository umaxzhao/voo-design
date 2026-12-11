// IME composition in the canvas text overlay: intermediate CJK text must not
// break the layer, the caret stays where the IME put it, and Escape during a
// composition is left to the IME instead of closing the edit session.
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
  // New contract (738924b88): pinyin stays in the textarea, the canvas
  // node is only updated when the composition ends.
  assert.equal(during.text, "AB", "intermediate composition stays out of the layer");
  assert.equal(during.editing, "title");
  assert.equal(during.caret, 2, "caret stays after the composed character");

  // Escape while composing belongs to the IME, not the editor.
  await textarea.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keydown", {
    bubbles: true, key: "Escape", keyCode: 229, isComposing: true,
  })));
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__vooEditor.getEditingTextId()), "title", "composition Escape does not end editing");

  await textarea.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "中" }));
  });
  await page.waitForTimeout(100);
  // The Escape above cancelled this composition, so compositionend restores
  // the pre-composition value instead of committing the pinyin candidate.
  const after = await page.evaluate(() => ({
    text: window.__vooEditor.getNode("title").text,
    value: document.querySelector('textarea[aria-label="title"]')?.value,
    editing: window.__vooEditor.getEditingTextId(),
  }));
  assert.equal(after.text, "AB", "a cancelled composition is not committed");
  assert.equal(after.value, "AB", "the textarea restores the pre-composition value");
  assert.equal(after.editing, "title");

  // A composition that ends normally commits exactly once.
  await textarea.evaluate((element) => {
    element.focus();
    element.setSelectionRange(1, 1);
    element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  });
  await writeComposition("A中B", 2, true);
  await textarea.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "中" }));
  });
  await page.waitForTimeout(100);
  const cancelled = await page.evaluate(() => ({
    text: window.__vooEditor.getNode("title").text,
    value: document.querySelector('textarea[aria-label="title"]')?.value,
    editing: window.__vooEditor.getEditingTextId(),
  }));
  assert.equal(cancelled.text, "A中B", "a finished composition commits");
  assert.equal(cancelled.value, "A中B");

  await textarea.press("Escape");
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__vooEditor.getEditingTextId()), null);
  console.log(JSON.stringify({ passed: ["composition intermediate deferred", "caret", "composing Escape cancels", "compositionend commits"], during, after, cancelled }));
});
