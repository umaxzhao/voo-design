// Keyboard focus stays visible where the control itself is invisible: the
// layers tree (aria-activedescendant composite) and the opacity-0 colour
// inputs painted by their swatches.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, tool }) => {
  await tool("build_layout", {
    nodes: [
      { type: "rect", name: "Focus card", x: 60, y: 60, width: 220, height: 140, fill: "#4F7CFF" },
      { type: "text", name: "Focus title", text: "Hello", x: 60, y: 230, width: 260, height: 40, fontSize: 24, fill: "#FF0000" },
    ],
  });
  await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.length > 1);
  await page.evaluate(() => window.__vooEditor.clearSelection?.());
  await page.waitForTimeout(400);

  // Keyboard modality makes programmatic focus match :focus-visible.
  await page.keyboard.press("Tab");
  const tree = await page.evaluate(() => {
    const list = document.querySelector("[data-layers-list]");
    list.focus();
    const style = getComputedStyle(list);
    return { active: document.activeElement === list, outline: style.outline, activeDescendant: list.getAttribute("aria-activedescendant") };
  });
  assert.equal(tree.active, true, "the layers tree is focused");
  assert.equal(tree.activeDescendant, null, "nothing is selected, so no row can show focus");
  assert.match(tree.outline, /solid/, `the layers tree keeps the frame when no row can show focus: ${JSON.stringify(tree)}`);

  const backgroundInput = page.locator('input[type="color"][aria-label="Background color"]').first();
  assert.ok(await backgroundInput.count(), "the background colour input exists");
  const backgroundRing = await backgroundInput.evaluate((input) => {
    input.focus();
    const swatch = input.parentElement;
    return { active: document.activeElement === input, shadow: getComputedStyle(swatch).boxShadow };
  });
  assert.equal(backgroundRing.active, true, "the background colour input takes focus");
  assert.notEqual(backgroundRing.shadow, "none", `its swatch paints the focus ring: ${JSON.stringify(backgroundRing)}`);

  // Selection colours only render for a multi-selection with distinct paints.
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.selectExactly(editor.getDocument().nodes.map((node) => node.id));
  });
  await page.waitForTimeout(400);
  const selectionInput = page.locator('input[type="color"][aria-label^="Custom colour"]').first();
  assert.ok(await selectionInput.count(), "the selection colour input exists");
  const selectionRing = await selectionInput.evaluate((input) => {
    input.focus();
    const swatch = input.parentElement;
    return { active: document.activeElement === input, shadow: getComputedStyle(swatch).boxShadow };
  });
  assert.equal(selectionRing.active, true, "the selection colour input takes focus");
  assert.notEqual(selectionRing.shadow, "none", `its swatch paints the focus ring: ${JSON.stringify(selectionRing)}`);

  console.log(JSON.stringify({ tree: tree.outline, background: backgroundRing.shadow, selection: selectionRing.shadow }));
  console.log("focus visibility e2e passed");
}, {
  preparePage: (page) => page.addInitScript(() => localStorage.setItem("ciw.locale", "en")),
});
