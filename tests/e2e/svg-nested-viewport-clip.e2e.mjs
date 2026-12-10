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
  console.log("PASS nested svg viewport clips its overflow at 50px, content inside still paints");

  // Rotated viewport: the mask is a quad, not an axis-aligned box.
  const rotated = readFileSync(
    new URL("../fixtures/roundtrip/nested-viewport-rotated.svg", import.meta.url),
    "utf8",
  );
  const rotatedEvidence = await page.evaluate(async (svgText) => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svgText));
    const engine = window.__vooEditor;
    const paint = () => {
      engine.setDoc({ ...voo.document, isCanvasRoot: true });
      engine.commitEditorDocument();
      const context = engine.exportPngCanvas(1).getContext("2d");
      return (x, y) => [...context.getImageData(x, y, 1, 1).data];
    };
    const after = paint();
    // Viewport-space (9,9) stays inside both; (12,12) is only inside the rect.
    const inside = after(49, 45);
    const outside = after(53, 61);
    const clip = voo.document.nodes.find((node) => node.maskBase);
    engine.setDoc({ ...voo.document, isCanvasRoot: true,
      nodes: voo.document.nodes.filter((node) => !node.maskBase).map(({ clipTo, ...node }) => node) });
    engine.commitEditorDocument();
    const rawCtx = engine.exportPngCanvas(1).getContext("2d");
    return {
      inside,
      outside,
      beforeOutside: [...rawCtx.getImageData(53, 61, 1, 1).data],
      clip: { kind: clip.kind, points: clip.points?.length },
    };
  }, rotated);
  console.log("rotated pixels:", JSON.stringify(rotatedEvidence));
  assert.deepEqual(rotatedEvidence.clip, { kind: "path", points: 4 });
  assert.ok(rotatedEvidence.inside[0] > 180 && rotatedEvidence.inside[3] > 0, `rotated inside=${rotatedEvidence.inside}`);
  assert.equal(rotatedEvidence.outside[3], 0, `rotated outside=${rotatedEvidence.outside}`);
  assert.ok(rotatedEvidence.beforeOutside[0] > 180 && rotatedEvidence.beforeOutside[3] > 0, `rotated before=${rotatedEvidence.beforeOutside}`);
  console.log("PASS rotated svg viewport clips to its quad mask");

  // A rounded ancestor clip-path must intersect the viewport clip: the corner
  // of the viewport sits outside the ancestor's rounded rect and must not leak.
  const rounded = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
    '<defs><clipPath id="round"><rect x="0" y="0" width="100" height="100" rx="50"/></clipPath></defs>' +
    '<g clip-path="url(#round)"><svg x="10" y="10" width="40" height="40" viewBox="0 0 10 10">' +
    '<rect x="0" y="0" width="5" height="5" fill="#e0483f"/></svg></g></svg>';
  const roundedEvidence = await page.evaluate(async (svgText) => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svgText));
    const engine = window.__vooEditor;
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { corner: at(10, 10), edge: at(12, 12), deep: at(14, 14), middle: at(20, 20) };
  }, rounded);
  console.log("rounded pixels:", JSON.stringify(roundedEvidence));
  assert.equal(roundedEvidence.corner[3], 0, `rounded corner=${roundedEvidence.corner}`);
  assert.equal(roundedEvidence.edge[3], 0, `rounded edge=${roundedEvidence.edge}`);
  assert.ok(roundedEvidence.middle[3] > 200, `rounded middle=${roundedEvidence.middle}`);
  console.log("PASS rounded ancestor clip-path intersects the nested viewport");

  // <use> of a <symbol>: its clip, transform and opacity must all reach pixels.
  const symbolSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
    '<defs><clipPath id="sc"><rect x="0" y="0" width="10" height="10"/></clipPath></defs>' +
    '<symbol id="s" clip-path="url(#sc)" transform="translate(5 5)" opacity="0.5">' +
    '<rect x="0" y="0" width="30" height="30" fill="#e0483f"/></symbol>' +
    '<use href="#s"/></svg>';
  const symbolEvidence = await page.evaluate(async (svgText) => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svgText));
    const engine = window.__vooEditor;
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return {
      insideClip: at(7, 7),
      outsideClip: at(20, 20),
      beforeTransform: at(2, 2),
      nodes: voo.document.nodes.map((node) => ({ kind: node.kind, mask: node.maskBase ?? false, clip: node.clipTo ?? null, opacity: node.opacity })),
    };
  }, symbolSvg);
  console.log("symbol pixels:", JSON.stringify(symbolEvidence));
  assert.ok(symbolEvidence.insideClip[0] > 180, `inside=${symbolEvidence.insideClip}`);
  // The symbol's opacity halves the alpha.
  assert.ok(symbolEvidence.insideClip[3] > 100 && symbolEvidence.insideClip[3] < 160, `alpha=${symbolEvidence.insideClip[3]}`);
  assert.equal(symbolEvidence.outsideClip[3], 0, `outside clip=${symbolEvidence.outsideClip}`);
  assert.equal(symbolEvidence.beforeTransform[3], 0, `before transform=${symbolEvidence.beforeTransform}`);
  console.log("PASS symbol clip, transform and opacity reach the pixels");

  // Nested opacity composites, and a display:none symbol paints nothing.
  const opacitySvg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
    '<g opacity="0.5"><rect x="10" y="10" width="20" height="20" fill="#e0483f" opacity="0.5"/></g>' +
    '<symbol id="hidden" display="none"><rect x="60" y="60" width="20" height="20" fill="#00ff00"/></symbol>' +
    '<use href="#hidden"/></svg>';
  const opacityEvidence = await page.evaluate(async (svgText) => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svgText));
    const engine = window.__vooEditor;
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { nested: at(15, 15), hiddenSymbol: at(65, 65), count: voo.document.nodes.length };
  }, opacitySvg);
  console.log("opacity pixels:", JSON.stringify(opacityEvidence));
  assert.ok(opacityEvidence.nested[3] > 50 && opacityEvidence.nested[3] < 80, `nested alpha=${opacityEvidence.nested[3]}`);
  assert.equal(opacityEvidence.hiddenSymbol[3], 0, `hidden symbol=${opacityEvidence.hiddenSymbol}`);
  console.log("PASS nested opacity multiplies and display:none paints nothing");

  // visibility is inherited but a child may override it; display:none never paints.
  const visibilitySvg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
    '<g visibility="hidden">' +
    '<rect x="10" y="10" width="20" height="20" fill="#e0483f" visibility="visible"/>' +
    '<rect x="40" y="10" width="20" height="20" fill="#00ff00"/>' +
    '</g>' +
    '<g display="none"><rect x="60" y="60" width="20" height="20" fill="#0000ff"/></g>' +
    '<rect x="10" y="60" width="20" height="20" fill="#ffaa00" display="none"/>' +
    '</svg>';
  const visibilityEvidence = await page.evaluate(async (svgText) => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svgText));
    const engine = window.__vooEditor;
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { visibleChild: at(15, 15), inheritedHidden: at(45, 15), hiddenGroup: at(65, 65), hiddenShape: at(15, 65), count: voo.document.nodes.length };
  }, visibilitySvg);
  console.log("visibility pixels:", JSON.stringify(visibilityEvidence));
  assert.ok(visibilityEvidence.visibleChild[0] > 180 && visibilityEvidence.visibleChild[3] > 200, `visible child=${visibilityEvidence.visibleChild}`);
  assert.equal(visibilityEvidence.inheritedHidden[3], 0, `inherited hidden=${visibilityEvidence.inheritedHidden}`);
  assert.equal(visibilityEvidence.hiddenGroup[3], 0, `display:none group=${visibilityEvidence.hiddenGroup}`);
  assert.equal(visibilityEvidence.hiddenShape[3], 0, `display:none shape=${visibilityEvidence.hiddenShape}`);
  console.log("PASS visibility overrides and display:none match the SVG rules");

  // Symbol clip combined with nested opacity: use 0.5 x symbol 0.5 x child 0.5.
  const combinedSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
    '<defs><clipPath id="cc"><rect x="0" y="0" width="10" height="10"/></clipPath></defs>' +
    '<symbol id="s" clip-path="url(#cc)" opacity="0.5" transform="translate(5 5)">' +
    '<rect x="0" y="0" width="30" height="30" fill="#e0483f" opacity="0.5"/></symbol>' +
    '<use href="#s" opacity="0.5"/></svg>';
  const combinedEvidence = await page.evaluate(async (svgText) => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svgText));
    const engine = window.__vooEditor;
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { inside: at(7, 7), outsideClip: at(20, 20), beforeTransform: at(2, 2) };
  }, combinedSvg);
  console.log("combined pixels:", JSON.stringify(combinedEvidence));
  assert.ok(combinedEvidence.inside[0] > 180, `combined inside=${combinedEvidence.inside}`);
  // 0.5 x 0.5 x 0.5 = 0.125 -> alpha about 32.
  assert.ok(combinedEvidence.inside[3] >= 25 && combinedEvidence.inside[3] <= 40, `combined alpha=${combinedEvidence.inside[3]}`);
  assert.equal(combinedEvidence.outsideClip[3], 0, `combined outside clip=${combinedEvidence.outsideClip}`);
  assert.equal(combinedEvidence.beforeTransform[3], 0, `combined before transform=${combinedEvidence.beforeTransform}`);
  console.log("PASS symbol clip composes with nested opacity");
}, { mcpLink: true });
