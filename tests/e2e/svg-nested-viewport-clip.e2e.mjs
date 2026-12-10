import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Pixel proof that a nested <svg> viewport clips its overflow: the fixture's
// inner rect extends past its 40x40 viewport at (10,10), so the pixel beyond
// the viewport must stay background while the pixel inside stays the rect.
await withEditorBrowser(async ({ page }) => {
  const svg = readFileSync(
    new URL("../fixtures/roundtrip/nested-viewport-overflow.svg", import.meta.url),
    "utf8",
  );
  const evidence = await page.evaluate(async (svgText) => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svgText));
    const engine = window.__vooEditor;
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const canvas = engine.exportPngCanvas(1);
    if (!canvas) throw new Error("no canvas");
    const context = canvas.getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    const after = { inside: at(45, 45), outside: at(55, 55), far: at(58, 58) };
    // Same document with the viewport clip removed: this is the old behaviour.
    engine.setDoc({ ...voo.document, isCanvasRoot: true,
      nodes: voo.document.nodes.filter((node) => !node.maskBase).map(({ clipTo, ...node }) => node) });
    engine.commitEditorDocument();
    const raw = engine.exportPngCanvas(1).getContext("2d");
    const before = { outside: [...raw.getImageData(55, 55, 1, 1).data], far: [...raw.getImageData(58, 58, 1, 1).data] };
    return {
      width: canvas.width,
      height: canvas.height,
      ...after,
      before,
      clipNodes: voo.document.nodes.filter((node) => node.maskBase).map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height })),
    };
  }, svg);
  console.log("pixels:", JSON.stringify(evidence));
  assert.equal(evidence.width, 100);
  assert.equal(evidence.height, 100);
  assert.deepEqual(evidence.clipNodes, [{ x: 10, y: 10, width: 40, height: 40 }]);
  // Inside the viewport the red rect still paints.
  assert.ok(evidence.inside[0] > 180 && evidence.inside[1] < 90, `inside=${evidence.inside}`);
  // Past the viewport edge the overflow is clipped away (transparent page).
  assert.equal(evidence.outside[3], 0, `outside=${evidence.outside}`);
  assert.equal(evidence.far[3], 0, `far=${evidence.far}`);
  // Before the fix the same pixels were painted by the overflowing rect.
  assert.ok(evidence.before.outside[0] > 180 && evidence.before.outside[3] > 0, `before=${evidence.before.outside}`);
  assert.ok(evidence.before.far[0] > 180 && evidence.before.far[3] > 0, `before far=${evidence.before.far}`);
  console.log("PASS nested svg viewport clips its overflow at 50px, content inside still paints");}, { mcpLink: true });
