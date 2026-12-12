import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const snapshot = () => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="editor-properties-panel"]');
    return {
      text: panel?.innerText.slice(0, 900) ?? "",
      spin: [...(panel?.querySelectorAll("input[role=spinbutton]") ?? [])].map((el) => ({ label: el.getAttribute("aria-label"), value: el.value, placeholder: el.placeholder })),
    };
  });
  await page.evaluate(async () => {
    const model = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 800, height: 500, nodes: [
      { ...model.createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "rect", name: "Rect layer" },
      { ...model.createTextNode({ x: 260, y: 100, text: "Hello", fontSize: 24 }), id: "text", name: "Text layer" },
      { ...model.createRectNode({ x: 420, y: 100, width: 70, height: 50 }), id: "other-rect", name: "Other rect" },
    ] });
  });
  const cases = {};
  for (const [name, ids] of Object.entries({ mixed: ["rect", "text"], textOnly: ["text"], rects: ["rect", "other-rect"] })) {
    await page.evaluate((ids) => window.__vooEditor.selectExactly(ids), ids);
    await page.waitForTimeout(300);
    cases[name] = await snapshot();
  }
  assert.match(cases.mixed.text, /Transform/);
  assert.match(cases.mixed.text, /Appearance/);
  assert.doesNotMatch(cases.mixed.text, /Typography/, "mixed kinds must not show text-only controls");
  assert.equal(cases.mixed.spin.find((field) => field.label === "X")?.placeholder, "Mixed");
  assert.match(cases.textOnly.text, /Typography/, "text-only keeps typography");
  assert.doesNotMatch(cases.rects.text, /Typography/, "rect-only has no typography");
  console.log(JSON.stringify({ passed: ["mixed shows common sections", "mixed hides typography", "text-only keeps typography", "rect-only hides typography"] }));
});
