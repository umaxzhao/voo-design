import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    e.selectExactly([]);
    const emptyExport = e.exportSelectionPng([]);
    const missingExport = e.exportSelectionPng(["missing-id"]);
    let copyError = null;
    try { await e.copy(); } catch (error) { copyError = String(error); }
    const emptyPaste = e.paste();
    let svgError = null;
    try { await e.copySelectedSvg(); } catch (error) { svgError = String(error); }

    const node = e.addRectAt({ x: 80, y: 80 });
    e.updateNode(node.id, { width: 30, height: 30, fill: "#ff0000" });
    const valid = e.exportSelectionPng([node.id]);
    return {
      emptyExport, missingExport, copyError, emptyPaste, svgError,
      validHasData: Boolean(valid?.dataUrl),
      validBounds: valid?.bounds ?? null,
    };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.emptyExport, null);
  assert.equal(result.missingExport, null);
  assert.equal(result.copyError, null);
  assert.equal(result.emptyPaste, false);
  assert.equal(result.svgError, null);
  assert.equal(result.validHasData, true);
});
