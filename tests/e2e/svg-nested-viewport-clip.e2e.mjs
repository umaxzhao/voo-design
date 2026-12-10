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

  // SVG text: tspan inline size/paint, and vertical writing mode.
  const textEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const inkBox = (svg, predicate = (data) => data[3] > 0) => {
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      engine.setDoc({ ...voo.document, isCanvasRoot: true });
      engine.commitEditorDocument();
      const canvas = engine.exportPngCanvas(1);
      const context = canvas.getContext("2d");
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity, top = Infinity, right = -1, bottom = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          const offset = (y * canvas.width + x) * 4;
          if (!predicate(data.slice(offset, offset + 4))) continue;
          left = Math.min(left, x); top = Math.min(top, y);
          right = Math.max(right, x); bottom = Math.max(bottom, y);
        }
      }
      return { width: right - left + 1, height: bottom - top + 1 };
    };
    const open = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80">';
    return {
      styled: inkBox(open + '<text x="10" y="40" font-size="10" fill="#000"><tspan style="font-size:20px;fill:#ff0000">HH</tspan></text></svg>',
        (data) => data[0] > 150 && data[1] < 110 && data[3] > 0),
      vertical: inkBox(open + '<text x="30" y="20" font-size="12" writing-mode="vertical-rl">AB</text></svg>'),
      horizontal: inkBox(open + '<text x="30" y="20" font-size="12">AB</text></svg>'),
    };
  });
  console.log("text pixels:", JSON.stringify(textEvidence));
  assert.ok(textEvidence.styled.height >= 12, `styled tspan ink height=${textEvidence.styled.height}`);
  assert.ok(textEvidence.vertical.height > textEvidence.vertical.width, `vertical=${JSON.stringify(textEvidence.vertical)}`);
  assert.ok(textEvidence.horizontal.width > textEvidence.horizontal.height, `horizontal=${JSON.stringify(textEvidence.horizontal)}`);
  console.log("PASS text keeps tspan size and stacks vertically");

  // tspan runs: dx moves the ink, textLength sets its width.
  const runEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const inkBox = (svg) => {
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      engine.setDoc({ ...voo.document, isCanvasRoot: true });
      engine.commitEditorDocument();
      const canvas = engine.exportPngCanvas(1);
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity, right = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      return { left, width: right - left + 1 };
    };
    const open = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80">';
    return {
      plain: inkBox(open + '<text x="10" y="40" font-size="12">AB</text></svg>'),
      dx: inkBox(open + '<text x="10" y="40" font-size="12"><tspan dx="40">AB</tspan></text></svg>'),
      stretched: inkBox(open + '<text x="10" y="40" font-size="12"><tspan textLength="100">AB</tspan></text></svg>'),
    };
  });
  console.log("run pixels:", JSON.stringify(runEvidence));
  assert.ok(runEvidence.dx.left >= runEvidence.plain.left + 35, `dx left=${runEvidence.dx.left}`);
  assert.ok(runEvidence.stretched.width > runEvidence.plain.width + 40, `textLength width=${runEvidence.stretched.width}`);
  console.log("PASS tspan dx and textLength move and stretch the ink");

  // tspan rotate and multi-line runs.
  const rotateEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const inkBox = (svg) => {
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      engine.setDoc({ ...voo.document, isCanvasRoot: true });
      engine.commitEditorDocument();
      const canvas = engine.exportPngCanvas(1);
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let top = Infinity, bottom = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      return { height: bottom - top + 1, textNodes: voo.document.nodes.filter((node) => node.text !== undefined).length };
    };
    const open = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120">';
    const flat = inkBox(open + '<text x="20" y="60" font-size="12">AB</text></svg>');
    const rotated = inkBox(open + '<text x="20" y="60" font-size="12"><tspan rotate="30">AB</tspan></text></svg>');
    const oneLine = inkBox(open + '<text x="20" y="40" font-size="12"><tspan>Line</tspan></text></svg>');
    const twoLines = inkBox(open + '<text x="20" y="40" font-size="12"><tspan>Line</tspan><tspan dy="20">Next</tspan></text></svg>');
    const mixed = inkBox(open + '<text x="20" y="40" font-size="12"><tspan>One</tspan><tspan dy="20">Two</tspan><tspan dy="30">Three</tspan></text></svg>');
    const rotateList = inkBox(open + '<text x="20" y="60" font-size="12"><tspan rotate="0 45">AB</tspan></text></svg>');
    const rotateNone = inkBox(open + '<text x="20" y="60" font-size="12"><tspan>AB</tspan></text></svg>');
    return { flat: flat.height, rotated: rotated.height, oneLine: oneLine.height, twoLines: twoLines.height,
      twoLineNodes: twoLines.textNodes, mixed: mixed.height, mixedNodes: mixed.textNodes,
      rotateList: rotateList.height, rotateListNodes: rotateList.textNodes, rotateNone: rotateNone.height };
  });
  console.log("rotate pixels:", JSON.stringify(rotateEvidence));
  assert.ok(rotateEvidence.rotated > rotateEvidence.flat, `rotated height=${rotateEvidence.rotated} flat=${rotateEvidence.flat}`);
  assert.ok(rotateEvidence.twoLines > rotateEvidence.oneLine + 10, `two lines=${rotateEvidence.twoLines} one=${rotateEvidence.oneLine}`);
  assert.equal(rotateEvidence.twoLineNodes, 1, "both lines live in one paragraph node");
  assert.equal(rotateEvidence.rotateListNodes, 2, "each character of a rotate list is its own node");
  assert.ok(rotateEvidence.rotateList > rotateEvidence.rotateNone, `rotated list=${rotateEvidence.rotateList} flat=${rotateEvidence.rotateNone}`);
  console.log("PASS tspan rotate tilts the ink and dy stacks a second line");

  // clipPathUnits=objectBoundingBox: half of the element box stays visible.
  const unitsEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><clipPath id="c" clipPathUnits="objectBoundingBox"><rect width="0.5" height="1"/></clipPath></defs>' +
      '<rect x="10" y="20" width="100" height="50" fill="#e0483f" clip-path="url(#c)"/></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { inside: at(30, 40), outside: at(80, 40), clip: voo.document.nodes.filter((node) => node.maskBase).map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height })) };
  });
  console.log("units pixels:", JSON.stringify(unitsEvidence));
  assert.ok(unitsEvidence.clip.some((node) => node.x === 10 && node.y === 20 && node.width === 50 && node.height === 50), JSON.stringify(unitsEvidence.clip));
  assert.ok(unitsEvidence.inside[0] > 180 && unitsEvidence.inside[3] > 200, `inside=${unitsEvidence.inside}`);
  assert.equal(unitsEvidence.outside[3], 0, `outside=${unitsEvidence.outside}`);
  console.log("PASS objectBoundingBox clip maps to the element box");

  // maskContentUnits=objectBoundingBox: the white mask covers half the box.
  const maskEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><mask id="m" maskContentUnits="objectBoundingBox"><rect width="0.5" height="1" fill="#ffffff"/></mask></defs>' +
      '<rect x="10" y="20" width="100" height="50" fill="#e0483f" mask="url(#m)"/></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { inside: at(30, 40), outside: at(80, 40), mask: voo.document.nodes.filter((node) => node.maskBase).map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height })) };
  });
  console.log("mask pixels:", JSON.stringify(maskEvidence));
  assert.ok(maskEvidence.mask.some((node) => node.x === 10 && node.y === 20 && node.width === 50 && node.height === 50), JSON.stringify(maskEvidence.mask));
  assert.ok(maskEvidence.inside[0] > 180 && maskEvidence.inside[3] > 200, `mask inside=${maskEvidence.inside}`);
  assert.equal(maskEvidence.outside[3], 0, `mask outside=${maskEvidence.outside}`);
  console.log("PASS objectBoundingBox mask content maps to the element box");

  // The explicit mask region limits the revealed area to 20x20.
  const regionEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="20" height="20">' +
      '<rect width="40" height="40" fill="#ffffff"/></mask></defs>' +
      '<rect width="50" height="50" fill="#e0483f" mask="url(#m)"/></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { inRegion: at(10, 10), outsideRegion: at(30, 30), masks: voo.document.nodes.filter((node) => node.maskBase).map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height, clip: node.clipTo ?? null })) };
  });
  console.log("region pixels:", JSON.stringify(regionEvidence));
  assert.equal(regionEvidence.masks.length, 2);
  assert.ok(regionEvidence.inRegion[3] > 200, `region inside=${regionEvidence.inRegion}`);
  assert.equal(regionEvidence.outsideRegion[3], 0, `region outside=${regionEvidence.outsideRegion}`);
  console.log("PASS the explicit mask region limits the revealed area");

  // The default region (-10% / 120%) caps an oversized mask content.
  const defaultRegionEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><mask id="m"><rect width="200" height="200" fill="#ffffff"/></mask></defs>' +
      '<rect width="20" height="20" fill="#e0483f" mask="url(#m)"/></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    const paint = (document) => {
      engine.setDoc({ ...document, isCanvasRoot: true });
      engine.commitEditorDocument();
      const context = engine.exportPngCanvas(1).getContext("2d");
      return (x, y) => [...context.getImageData(x, y, 1, 1).data];
    };
    const after = paint(voo.document);
    // Same document without the default region: the oversized content is free.
    const withoutRegion = { ...voo.document,
      nodes: voo.document.nodes
        .filter((node) => !(node.maskBase && node.width === 24))
        .map((node) => (node.maskBase && node.width === 200 ? { ...node, clipTo: undefined } : node)) };
    const before = paint(withoutRegion);
    return {
      inside: after(10, 10),
      outsideRegion: after(30, 30),
      beforeOutsideRegion: before(30, 30),
      region: voo.document.nodes.filter((node) => node.maskBase).map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height })),
    };
  });
  console.log("default region pixels:", JSON.stringify(defaultRegionEvidence));
  assert.ok(defaultRegionEvidence.region.some((node) => node.width === 24 && node.height === 24), "the default region is 120% of the 20px box");
  assert.ok(defaultRegionEvidence.inside[3] > 200, `region inside=${defaultRegionEvidence.inside}`);
  assert.equal(defaultRegionEvidence.outsideRegion[3], 0, `region outside=${defaultRegionEvidence.outsideRegion}`);
  // The default region always contains the element, so pixels on the element do
  // not change; the region is structural fidelity for the mask content.
  assert.deepEqual(defaultRegionEvidence.beforeOutsideRegion, defaultRegionEvidence.outsideRegion);
  console.log("PASS the default mask region is imported without changing element pixels");

  // userSpaceOnUse percentages are viewport-based: 25%/50% of 200 = (50,50,100,100).
  const viewportMaskEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><mask id="m" maskUnits="userSpaceOnUse" x="25%" y="25%" width="50%" height="50%">' +
      '<rect width="200" height="200" fill="#ffffff"/></mask></defs>' +
      '<rect width="200" height="200" fill="#e0483f" mask="url(#m)"/></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { inside: at(60, 60), outside: at(20, 20), region: voo.document.nodes.filter((node) => node.maskBase).map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height })) };
  });
  console.log("viewport mask pixels:", JSON.stringify(viewportMaskEvidence));
  assert.ok(viewportMaskEvidence.region.some((node) => node.x === 50 && node.y === 50 && node.width === 100 && node.height === 100), JSON.stringify(viewportMaskEvidence.region));
  assert.ok(viewportMaskEvidence.inside[3] > 200, `viewport mask inside=${viewportMaskEvidence.inside}`);
  assert.equal(viewportMaskEvidence.outside[3], 0, `viewport mask outside=${viewportMaskEvidence.outside}`);
  console.log("PASS userSpaceOnUse mask percentages follow the viewport");

  // Inside a nested svg the nearest viewport is the nested one (10x10 scaled 10x).
  const nestedViewportEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><mask id="m" maskUnits="userSpaceOnUse" x="50%" y="50%" width="50%" height="50%">' +
      '<rect width="10" height="10" fill="#ffffff"/></mask></defs>' +
      '<svg x="0" y="0" width="100" height="100" viewBox="0 0 10 10">' +
      '<rect width="10" height="10" fill="#e0483f" mask="url(#m)"/></svg></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { inside: at(60, 60), outside: at(20, 20),
      region: voo.document.nodes.filter((node) => node.maskBase).map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height })) };
  });
  console.log("nested viewport mask pixels:", JSON.stringify(nestedViewportEvidence));
  assert.ok(nestedViewportEvidence.region.some((node) => node.x === 50 && node.y === 50 && node.width === 50 && node.height === 50), JSON.stringify(nestedViewportEvidence.region));
  assert.ok(nestedViewportEvidence.inside[3] > 200, `nested inside=${nestedViewportEvidence.inside}`);
  assert.equal(nestedViewportEvidence.outside[3], 0, `nested outside=${nestedViewportEvidence.outside}`);
  console.log("PASS nested svg mask percentages use the nearest viewport");

  // skewX(20) shifts x with y: a point that is inside the unskewed region is
  // outside the skewed quad.
  const skewEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><mask id="m" maskUnits="userSpaceOnUse" x="25%" y="25%" width="50%" height="50%">' +
      '<rect width="200" height="200" fill="#ffffff"/></mask></defs>' +
      '<g transform="skewX(20)"><rect width="200" height="200" fill="#e0483f" mask="url(#m)"/></g></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    const region = voo.document.nodes.find((node) => node.maskBase && node.kind === "path");
    return {
      regionKind: region?.kind,
      regionPoints: region?.points?.length,
      // y=140 shifts the region by tan(20)*140 ~ 51px, so x=55 is left of it.
      outsideSkewed: at(55, 140),
      // (100,100) sits between the skewed left (86) and right (186) edges.
      insideSkewed: at(100, 100),
    };
  });
  console.log("skew pixels:", JSON.stringify(skewEvidence));
  assert.equal(skewEvidence.regionKind, "path");
  assert.equal(skewEvidence.regionPoints, 4);
  assert.equal(skewEvidence.outsideSkewed[3], 0, `skewed outside=${skewEvidence.outsideSkewed}`);
  assert.ok(skewEvidence.insideSkewed[3] > 200, `skewed inside=${skewEvidence.insideSkewed}`);
  console.log("PASS skew maps the region to its parallelogram");

  // Text clipped by a skewed clipPath stays inside the skewed band.
  const skewTextEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><clipPath id="c"><rect x="40" y="0" width="40" height="200"/></clipPath></defs>' +
      '<g transform="skewX(20)"><text x="0" y="100" font-size="80" fill="#e0483f" clip-path="url(#c)">HH</text></g></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const data = context.getImageData(0, 0, 200, 200).data;
    const ink = (test) => {
      let left = Infinity, right = -1;
      for (let y = 0; y < 200; y += 1) for (let x = 0; x < 200; x += 1) {
        if (data[(y * 200 + x) * 4 + 3] === 0) continue;
        if (!test(x, y)) continue;
        left = Math.min(left, x); right = Math.max(right, x);
      }
      return { left, right };
    };
    // At the baseline (y=100) the clip band is 40+tan(20)*100 .. 80+tan(20)*100.
    const shift = Math.tan((20 * Math.PI) / 180) * 100;
    return { ink: ink(() => true), band: { left: 40 + shift, right: 80 + shift } };
  });
  console.log("skew text pixels:", JSON.stringify(skewTextEvidence));
  assert.ok(skewTextEvidence.ink.right <= skewTextEvidence.band.right + 2, `ink right=${skewTextEvidence.ink.right} band=${skewTextEvidence.band.right}`);
  console.log("PASS skewed text stays inside its skewed clip");

  // A rounded clip keeps its arcs under skew: the bbox corner is still clipped.
  const roundedSkewEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><clipPath id="c"><rect x="40" y="40" width="80" height="80" rx="20"/></clipPath></defs>' +
      '<g transform="skewX(20)"><rect width="200" height="200" fill="#e0483f" clip-path="url(#c)"/></g></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    engine.setDoc({ ...voo.document, isCanvasRoot: true });
    engine.commitEditorDocument();
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { corner: at(55, 41), center: at(110, 80) };
  });
  console.log("rounded skew pixels:", JSON.stringify(roundedSkewEvidence));
  assert.equal(roundedSkewEvidence.corner[3], 0, `corner=${roundedSkewEvidence.corner}`);
  assert.ok(roundedSkewEvidence.center[3] > 200, `center=${roundedSkewEvidence.center}`);
  console.log("PASS a rounded clip stays rounded under skew");

  // <image> import: structure only. The engine cannot resolve a data URL
  // synchronously here, so the pixels stay transparent and are not asserted.
  const imageEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const source = document.createElement("canvas");
    source.width = source.height = 8;
    const sourceContext = source.getContext("2d");
    sourceContext.fillStyle = "#e0483f";
    sourceContext.fillRect(0, 0, 8, 8);
    const dataUrl = source.toDataURL("image/png");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><clipPath id="c"><rect x="0" y="0" width="60" height="200"/></clipPath></defs>' +
      `<g transform="skewX(20)"><image href="${dataUrl}" x="0" y="0" width="100" height="100" clip-path="url(#c)"/></g></svg>`;
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    const image = voo.document.nodes.find((node) => node.kind === "image");
    return { kind: image?.kind, hasSrc: image?.src === dataUrl, width: image?.width, height: image?.height, clip: image?.clipTo ?? null };
  });
  console.log("image import:", JSON.stringify(imageEvidence));
  assert.equal(imageEvidence.kind, "image");
  assert.equal(imageEvidence.hasSrc, true);
  assert.equal(imageEvidence.height, 100);
  // skewX widens the box; translate is zero here so x stays at the origin.
  assert.ok(imageEvidence.width > 100, `skewed image width=${imageEvidence.width}`);
  assert.ok(imageEvidence.clip, "the skewed clip is attached to the image");
  console.log("PASS <image> imports with its transform and clip (pixels not asserted)");

  // dominant-baseline=middle moves the ink down by half the font size.
  const baselineEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const inkRows = async (extra) => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
        `<text x="20" y="50" font-size="20"${extra}>HH</text></svg>`;
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      await engine.open({ savedDoc: voo.document });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const canvas = engine.exportPngCanvas(1);
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let top = Infinity, bottom = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
          top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
      }
      return { top, bottom, center: (top + bottom) / 2 };
    };
    return { alphabetic: await inkRows(""), middle: await inkRows(' dominant-baseline="middle"'), hanging: await inkRows(' dominant-baseline="hanging"'), afterEdge: await inkRows(' dominant-baseline="text-after-edge"') };
  });
  console.log("baseline pixels:", JSON.stringify(baselineEvidence));
  assert.ok(baselineEvidence.middle.center > baselineEvidence.alphabetic.center + 3, "middle sits lower");
  assert.ok(baselineEvidence.hanging.center > baselineEvidence.middle.center, "hanging sits lowest");
  assert.ok(baselineEvidence.afterEdge.center < baselineEvidence.alphabetic.center, "text-after-edge sits highest");
  console.log("PASS dominant-baseline moves the ink");

  // A class rule in <style> paints the shape.
  const classEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      '<style>.brand { fill: #e0483f }</style>' +
      '<rect class="brand" x="10" y="10" width="40" height="40"/></svg>';
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    await engine.open({ savedDoc: voo.document });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { node: voo.document.nodes.find((node) => node.kind === "rect")?.fill, inside: at(20, 20), outside: at(60, 60) };
  });
  console.log("class pixels:", JSON.stringify(classEvidence));
  assert.equal(classEvidence.node, "#e0483f");
  assert.ok(classEvidence.inside[0] > 180 && classEvidence.inside[3] > 200, `class inside=${classEvidence.inside}`);
  assert.equal(classEvidence.outside[3], 0, `class outside=${classEvidence.outside}`);
  console.log("PASS a <style> class rule paints the shape");

  // Real async open path: the engine loads the bitmap before it is sampled.
  const asyncImageEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const source = document.createElement("canvas");
    source.width = source.height = 8;
    const sourceContext = source.getContext("2d");
    sourceContext.fillStyle = "#e0483f";
    sourceContext.fillRect(0, 0, 8, 8);
    const dataUrl = source.toDataURL("image/png");
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
      '<defs><clipPath id="c"><rect x="0" y="0" width="60" height="200"/></clipPath></defs>' +
      `<g transform="skewX(20)"><image href="${dataUrl}" x="0" y="0" width="100" height="100" clip-path="url(#c)"/></g></svg>`;
    await engine.open({ savedDoc: svgBytesToVooFile(new TextEncoder().encode(svg)).document });
    let bitmap = null;
    for (let attempt = 0; attempt < 100 && !bitmap; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const node = engine.getDocument().nodes.find((candidate) => candidate.kind === "image");
      bitmap = node ? engine.getNodeBitmap(node) : null;
    }
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { hasBitmap: Boolean(bitmap), inside: at(50, 50), outsideLeft: at(10, 50), outsideRight: at(80, 50) };
  });
  console.log("async image pixels:", JSON.stringify(asyncImageEvidence));
  assert.equal(asyncImageEvidence.hasBitmap, true, "the bitmap is loaded before sampling");
  assert.ok(asyncImageEvidence.inside[0] > 180 && asyncImageEvidence.inside[3] > 200, `inside=${asyncImageEvidence.inside}`);
  assert.equal(asyncImageEvidence.outsideLeft[3], 0, `outside left=${asyncImageEvidence.outsideLeft}`);
  assert.equal(asyncImageEvidence.outsideRight[3], 0, `outside right=${asyncImageEvidence.outsideRight}`);
  console.log("PASS a skewed <image> clip is verified on the async open path");

  // Real JPEG and WebP data URLs are fitted by their header size.
  const formatEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const source = document.createElement("canvas");
    source.width = 8;
    source.height = 4;
    const sourceContext = source.getContext("2d");
    sourceContext.fillStyle = "#e0483f";
    sourceContext.fillRect(0, 0, 8, 4);
    const result = {};
    for (const mime of ["image/jpeg", "image/webp"]) {
      const dataUrl = source.toDataURL(mime);
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        `<image href="${dataUrl}" x="0" y="0" width="100" height="100"/></svg>`;
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      const image = voo.document.nodes.find((node) => node.kind === "image");
      result[mime] = { x: image.x, y: image.y, width: image.width, height: image.height };
      if (mime === "image/webp") {
        await engine.open({ savedDoc: voo.document });
        let bitmap = null;
        for (let attempt = 0; attempt < 100 && !bitmap; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          const node = engine.getDocument().nodes.find((candidate) => candidate.kind === "image");
          bitmap = node ? engine.getNodeBitmap(node) : null;
        }
        const context = engine.exportPngCanvas(1).getContext("2d");
        result.pixels = { hasBitmap: Boolean(bitmap), center: [...context.getImageData(50, 50, 1, 1).data], topLeft: [...context.getImageData(5, 5, 1, 1).data] };
      }
    }
    return result;
  });
  console.log("format pixels:", JSON.stringify(formatEvidence));
  for (const mime of ["image/jpeg", "image/webp"]) {
    assert.equal(formatEvidence[mime].width, 100, `${mime} width`);
    assert.equal(formatEvidence[mime].height, 50, `${mime} height`);
    assert.equal(formatEvidence[mime].y, 25, `${mime} y`);
  }
  assert.equal(formatEvidence.pixels.hasBitmap, true);
  assert.ok(formatEvidence.pixels.center[0] > 180, `webp center=${formatEvidence.pixels.center}`);
  assert.equal(formatEvidence.pixels.topLeft[3], 0, `webp outside=${formatEvidence.pixels.topLeft}`);
  console.log("PASS JPEG and WebP fit by their header size and paint");

  // HTML <img> with an embedded data URL uses its intrinsic size on the async path.
  const htmlImgEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const source = document.createElement("canvas");
    source.width = 100;
    source.height = 40;
    const sourceContext = source.getContext("2d");
    sourceContext.fillStyle = "#e0483f";
    sourceContext.fillRect(0, 0, 100, 40);
    const dataUrl = source.toDataURL("image/png");
    const { parseHtmlStringToAst } = await import("/src/canvas/editor/html_import_parser.js");
    const { htmlTreeToDocument } = await import("/src/canvas/editor/html_import_document.js");
    const { doc } = htmlTreeToDocument(parseHtmlStringToAst(`<img src="${dataUrl}">`), { width: 200, height: 200 });
    const image = doc.nodes.find((node) => node.kind === "image");
    await engine.open({ savedDoc: doc });
    let bitmap = null;
    for (let attempt = 0; attempt < 100 && !bitmap; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const node = engine.getDocument().nodes.find((candidate) => candidate.kind === "image");
      bitmap = node ? engine.getNodeBitmap(node) : null;
    }
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { size: { width: image.width, height: image.height }, hasBitmap: Boolean(bitmap), center: at(50, 20), outside: at(150, 20) };
  });
  console.log("html img pixels:", JSON.stringify(htmlImgEvidence));
  assert.equal(htmlImgEvidence.size.width, 100);
  assert.equal(htmlImgEvidence.size.height, 40);
  assert.equal(htmlImgEvidence.hasBitmap, true);
  assert.ok(htmlImgEvidence.center[0] > 180 && htmlImgEvidence.center[3] > 200, `center=${htmlImgEvidence.center}`);
  // The HTML document keeps its white page background outside the image.
  assert.ok(htmlImgEvidence.outside[0] > 240 && htmlImgEvidence.outside[1] > 240, `outside=${htmlImgEvidence.outside}`);
  console.log("PASS an HTML <img> data URL imports at its intrinsic size and paints");

  // Marker arrow: pixels past the line end come from the marker, not the line.
  const markerEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      '<defs><marker id="a" viewBox="0 0 10 10" markerWidth="20" markerHeight="20" refX="10" refY="5" orient="auto">' +
      '<path d="M0 0 L10 5 L0 10 Z" fill="#e0483f"/></marker></defs>' +
      '<line x1="10" y1="50" x2="60" y2="50" stroke="#000000" stroke-width="1" marker-end="url(#a)"/></svg>';
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    await engine.open({ savedDoc: voo.document });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (engine.getDocument().nodes.filter((node) => node.fill === "#e0483f").length) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { marker: at(50, 50), beyond: at(70, 50) };
  });
  console.log("marker pixels:", JSON.stringify(markerEvidence));
  assert.ok(markerEvidence.marker[0] > 180 && markerEvidence.marker[3] > 200, `marker=${markerEvidence.marker}`);
  assert.equal(markerEvidence.beyond[3], 0, `beyond=${markerEvidence.beyond}`);
  console.log("PASS the marker arrow paints past the line end");

  // markerUnits=strokeWidth: the same arrow scales with a 4px stroke.
  const markerUnitsEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      '<defs><marker id="a" viewBox="0 0 10 10" markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto">' +
      '<path d="M0 0 L10 5 L0 10 Z" fill="#e0483f"/></marker></defs>' +
      '<line x1="10" y1="50" x2="60" y2="50" stroke="#000000" stroke-width="4" marker-end="url(#a)"/></svg>';
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    const arrow = voo.document.nodes.find((node) => node.fill === "#e0483f");
    await engine.open({ savedDoc: voo.document });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { box: { x: arrow.x, y: arrow.y, width: arrow.width, height: arrow.height }, inside: at(30, 50), outside: at(10, 10) };
  });
  console.log("marker units pixels:", JSON.stringify(markerUnitsEvidence));
  assert.ok(markerUnitsEvidence.box.width > 35, `scaled width=${markerUnitsEvidence.box.width}`);
  assert.ok(markerUnitsEvidence.inside[0] > 180 && markerUnitsEvidence.inside[3] > 200, `inside=${markerUnitsEvidence.inside}`);
  assert.equal(markerUnitsEvidence.outside[3], 0, `outside=${markerUnitsEvidence.outside}`);
  console.log("PASS the marker scales with the stroke width");

  // orient=auto under a non-uniform transform follows the stretched line.
  const orientEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
      '<defs><marker id="a" viewBox="0 0 10 10" markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto">' +
      '<path d="M0 0 L10 5 L0 10 Z" fill="#e0483f"/></marker></defs>' +
      '<g transform="scale(2 1)"><line x1="10" y1="50" x2="50" y2="50" stroke="#000000" marker-end="url(#a)"/></g></svg>';
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    const arrow = voo.document.nodes.find((node) => node.fill === "#e0483f");
    await engine.open({ savedDoc: voo.document });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { box: { x: arrow.x, y: arrow.y, width: arrow.width, height: arrow.height }, inside: at(90, 50), outside: at(70, 40) };
  });
  console.log("orient pixels:", JSON.stringify(orientEvidence));
  // The arrow points along +x, so the stretched matrix doubles only its width.
  assert.ok(orientEvidence.box.width > orientEvidence.box.height * 1.8, `orient box=${JSON.stringify(orientEvidence.box)}`);
  assert.ok(orientEvidence.inside[0] > 180 && orientEvidence.inside[3] > 200, `orient inside=${orientEvidence.inside}`);
  assert.equal(orientEvidence.outside[3], 0, `orient outside=${orientEvidence.outside}`);
  console.log("PASS orient follows a non-uniform transform");

  // Pattern fill: the tile paints inside the shape and repeats.
  const patternEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      '<defs><pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10">' +
      '<rect width="5" height="5" fill="#e0483f"/></pattern></defs>' +
      '<rect x="10" y="10" width="20" height="20" fill="url(#p)"/></svg>';
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    const tiles = voo.document.nodes.filter((node) => node.fill === "#e0483f");
    await engine.open({ savedDoc: voo.document });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return {
      tiles: tiles.length,
      firstTile: at(12, 12),
      gap: at(17, 17),
      secondTile: at(22, 12),
      outside: at(5, 5),
    };
  });
  console.log("pattern pixels:", JSON.stringify(patternEvidence));
  assert.equal(patternEvidence.tiles, 4, "four 10x10 tiles cover a 20x20 rect");
  assert.ok(patternEvidence.firstTile[0] > 180 && patternEvidence.firstTile[3] > 200, `first=${patternEvidence.firstTile}`);
  assert.equal(patternEvidence.gap[3], 0, `gap=${patternEvidence.gap}`);
  assert.ok(patternEvidence.secondTile[0] > 180, `second=${patternEvidence.secondTile}`);
  assert.equal(patternEvidence.outside[3], 0, `outside=${patternEvidence.outside}`);
  console.log("PASS a pattern fill tiles inside the shape only");

  // Tile overflow: the 8..13 child must not leak past its 10px tile.
  const tileClipEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      '<defs><pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10">' +
      '<rect x="8" y="0" width="5" height="5" fill="#e0483f"/></pattern></defs>' +
      '<rect x="0" y="0" width="20" height="20" fill="url(#p)"/></svg>';
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    await engine.open({ savedDoc: voo.document });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return { ownTile: at(9, 2), leakedIntoNextTile: at(12, 2), nextTileOwn: at(19, 2) };
  });
  console.log("tile clip pixels:", JSON.stringify(tileClipEvidence));
  assert.ok(tileClipEvidence.ownTile[0] > 180 && tileClipEvidence.ownTile[3] > 200, `own=${tileClipEvidence.ownTile}`);
  assert.equal(tileClipEvidence.leakedIntoNextTile[3], 0, `leaked=${tileClipEvidence.leakedIntoNextTile}`);
  assert.ok(tileClipEvidence.nextTileOwn[0] > 180, `next=${tileClipEvidence.nextTileOwn}`);
  console.log("PASS pattern content is clipped to its tile");

  // A skewed tile clips to its parallelogram, not to its bounding box.
  const tileQuadEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      '<defs><pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10">' +
      '<rect x="8" y="0" width="5" height="5" fill="#e0483f"/></pattern></defs>' +
      '<g transform="skewX(20)"><rect x="0" y="0" width="20" height="20" fill="url(#p)"/></g></svg>';
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    await engine.open({ savedDoc: voo.document });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const context = engine.exportPngCanvas(1).getContext("2d");
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    // y=1: the parallelogram spans x 0.36..10.36, so 12 is outside it but inside
    // the bounding box; no tile has content there.
    return { insideTile: at(9, 1), insideBboxOnly: at(12, 1), outsideTile: at(15, 1) };
  });
  console.log("tile quad pixels:", JSON.stringify(tileQuadEvidence));
  assert.ok(tileQuadEvidence.insideTile[0] > 180 && tileQuadEvidence.insideTile[3] > 200, `inside=${tileQuadEvidence.insideTile}`);
  assert.equal(tileQuadEvidence.insideBboxOnly[3], 0, `bbox only=${tileQuadEvidence.insideBboxOnly}`);
  assert.equal(tileQuadEvidence.outsideTile[3], 0, `outside=${tileQuadEvidence.outsideTile}`);
  console.log("PASS a skewed pattern tile clips to its parallelogram");

  // clip-path and mask intersect regardless of which property comes first.
  const clipMaskEvidence = await page.evaluate(async () => {
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const engine = window.__vooEditor;
    const defs = '<defs><clipPath id="c"><rect x="0" y="0" width="50" height="100"/></clipPath>' +
      '<mask id="m"><rect x="0" y="0" width="100" height="50" fill="#ffffff"/></mask></defs>';
    const cases = {
      elementBoth: '<rect width="100" height="100" fill="#e0483f" clip-path="url(#c)" mask="url(#m)"/>',
      groupMaskChildClip: '<g mask="url(#m)"><rect width="100" height="100" fill="#e0483f" clip-path="url(#c)"/></g>',
    };
    const result = {};
    for (const [name, inner] of Object.entries(cases)) {
      const voo = svgBytesToVooFile(new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' + defs + inner + '</svg>'));
      await engine.open({ savedDoc: voo.document });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const context = engine.exportPngCanvas(1).getContext("2d");
      const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
      result[name] = { both: at(25, 25), clipOnly: at(75, 25), maskOnly: at(25, 75), neither: at(75, 75) };
    }
    return result;
  });
  console.log("clip+mask pixels:", JSON.stringify(clipMaskEvidence));
  for (const [name, entry] of Object.entries(clipMaskEvidence)) {
    assert.ok(entry.both[3] > 200, `${name} both=${entry.both}`);
    assert.equal(entry.clipOnly[3], 0, `${name} clip only=${entry.clipOnly}`);
    assert.equal(entry.maskOnly[3], 0, `${name} mask only=${entry.maskOnly}`);
    assert.equal(entry.neither[3], 0, `${name} neither=${entry.neither}`);
  }
  console.log("PASS clip-path and mask intersect in either order");

  // fill-rule on the path and clip-rule on the clip both decide the hole.
  const ruleEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const donut = "M 10 10 L 90 10 L 90 90 L 10 90 Z M 30 30 L 70 30 L 70 70 L 30 70 Z";
    const sample = async (inner) => {
      const voo = svgBytesToVooFile(new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${inner}</svg>`));
      await engine.open({ savedDoc: voo.document });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const context = engine.exportPngCanvas(1).getContext("2d");
      const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
      return { hole: at(50, 50), ring: at(20, 20) };
    };
    return {
      nonzero: await sample(`<path d="${donut}" fill="#e0483f" fill-rule="nonzero"/>`),
      evenodd: await sample(`<path d="${donut}" fill="#e0483f" fill-rule="evenodd"/>`),
      clipEvenodd: await sample(`<defs><clipPath id="c" clip-rule="evenodd"><path d="${donut}"/></clipPath></defs>` +
        '<rect width="100" height="100" fill="#e0483f" clip-path="url(#c)"/>'),
      defaultRule: await sample(`<path d="${donut}" fill="#e0483f"/>`),
    };
  });
  console.log("rule pixels:", JSON.stringify(ruleEvidence));
  assert.ok(ruleEvidence.nonzero.hole[3] > 200, `nonzero hole=${ruleEvidence.nonzero.hole}`);
  assert.equal(ruleEvidence.evenodd.hole[3], 0, `evenodd hole=${ruleEvidence.evenodd.hole}`);
  assert.ok(ruleEvidence.evenodd.ring[3] > 200, `evenodd ring=${ruleEvidence.evenodd.ring}`);
  assert.equal(ruleEvidence.clipEvenodd.hole[3], 0, `clip evenodd hole=${ruleEvidence.clipEvenodd.hole}`);
  // SVG's default is nonzero, so the same-winding donut stays solid in the middle.
  assert.ok(ruleEvidence.defaultRule.hole[3] > 200, `default hole=${ruleEvidence.defaultRule.hole}`);
  console.log("PASS fill-rule and clip-rule decide the hole");

  // textPath ink follows the arch instead of sitting on one baseline.
  const textPathEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
      '<defs><path id="p" d="M 20 80 Q 100 0 180 80"/></defs>' +
      '<text font-size="16" fill="#e0483f"><textPath href="#p">HELLOWORLD</textPath></text></svg>';
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
    await engine.open({ savedDoc: voo.document });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const canvas = engine.exportPngCanvas(1);
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const rows = new Set();
    let top = Infinity;
    let left = Infinity;
    let right = -1;
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
        rows.add(y);
        top = Math.min(top, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    return { top, width: right - left + 1, rows: rows.size };
  });
  console.log("textPath pixels:", JSON.stringify(textPathEvidence));
  // The arch rises to y=40; a single start-placed line would stay near y=64.
  assert.ok(textPathEvidence.top < 55, `top=${textPathEvidence.top}`);
  assert.ok(textPathEvidence.rows > 20, `rows=${textPathEvidence.rows}`);
  assert.ok(textPathEvidence.width > 80, `width=${textPathEvidence.width}`);
  console.log("PASS textPath ink follows the curve");

  // side=right paints below the path, side=left (default) above it.
  const sideEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const measure = async (side) => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
        '<defs><path id="p" d="M 10 50 L 180 50"/></defs>' +
        `<text font-size="16" fill="#e0483f"><textPath href="#p"${side ? ` side="${side}"` : ""}>AB</textPath></text></svg>`;
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      await engine.open({ savedDoc: voo.document });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const canvas = engine.exportPngCanvas(1);
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let top = Infinity;
      let bottom = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      return { top, bottom };
    };
    return { left: await measure(null), right: await measure("right") };
  });
  console.log("side pixels:", JSON.stringify(sideEvidence));
  assert.ok(sideEvidence.left.bottom < 60, `left=${JSON.stringify(sideEvidence.left)}`);
  assert.ok(sideEvidence.right.top >= 45, `right=${JSON.stringify(sideEvidence.right)}`);
  assert.ok(sideEvidence.right.top > sideEvidence.left.top, "right sits lower than left");
  console.log("PASS side=right paints on the other side of the path");

  // Flipped glyphs: the ink centroid of "F" mirrors inside its own box.
  const flipEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const measure = async (side) => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<defs><path id="p" d="M 20 50 L 80 50"/></defs>' +
        `<text font-size="40" fill="#e0483f"><textPath href="#p"${side ? ` side="${side}"` : ""}>F</textPath></text></svg>`;
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      await engine.open({ savedDoc: voo.document });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const canvas = engine.exportPngCanvas(1);
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let sx = 0, sy = 0, count = 0, left = Infinity, top = Infinity, right = -1, bottom = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
          sx += x; sy += y; count += 1;
          left = Math.min(left, x); top = Math.min(top, y);
          right = Math.max(right, x); bottom = Math.max(bottom, y);
        }
      }
      return { cx: (sx / count - left) / (right - left), cy: (sy / count - top) / (bottom - top) };
    };
    return { left: await measure(null), right: await measure("right") };
  });
  console.log("flip centroids:", JSON.stringify(flipEvidence));
  // "F" is top-left heavy; turned around it becomes bottom-right heavy.
  assert.ok(flipEvidence.left.cx < 0.5 && flipEvidence.left.cy < 0.5, `left=${JSON.stringify(flipEvidence.left)}`);
  assert.ok(flipEvidence.right.cx > 0.5 && flipEvidence.right.cy > 0.5, `right=${JSON.stringify(flipEvidence.right)}`);
  console.log("PASS side=right turns the glyphs around");

  // method=stretch spreads a short run across the whole path.
  const stretchEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const measure = async (extra) => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
        '<defs><path id="p" d="M 10 50 L 190 50"/></defs>' +
        `<text font-size="16" fill="#e0483f"><textPath href="#p"${extra}>AB</textPath></text></svg>`;
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      await engine.open({ savedDoc: voo.document });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const canvas = engine.exportPngCanvas(1);
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity, right = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      return { left, right, width: right - left + 1 };
    };
    return { align: await measure(""), stretch: await measure(' method="stretch"') };
  });
  console.log("stretch pixels:", JSON.stringify(stretchEvidence));
  assert.ok(stretchEvidence.stretch.width > stretchEvidence.align.width * 3,
    `stretch=${stretchEvidence.stretch.width} align=${stretchEvidence.align.width}`);
  assert.ok(stretchEvidence.stretch.right > 100, `stretch right=${stretchEvidence.stretch.right}`);
  console.log("PASS method=stretch spreads the ink across the path");

  // One stretched glyph must be wider than its natural ink.
  const glyphEvidence = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const { svgBytesToVooFile } = await import("/src/canvas/store/svg_document_io.js");
    const measure = async (extra) => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
        '<defs><path id="p" d="M 10 50 L 190 50"/></defs>' +
        `<text font-size="16" fill="#e0483f"><textPath href="#p"${extra}>A</textPath></text></svg>`;
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      await engine.open({ savedDoc: voo.document });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const canvas = engine.exportPngCanvas(1);
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity, right = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[(y * canvas.width + x) * 4 + 3] === 0) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      return right - left + 1;
    };
    return { align: await measure(""), stretch: await measure(' method="stretch"') };
  });
  console.log("glyph stretch pixels:", JSON.stringify(glyphEvidence));
  assert.ok(glyphEvidence.stretch > glyphEvidence.align * 3, `stretch=${glyphEvidence.stretch} align=${glyphEvidence.align}`);
  console.log("PASS method=stretch widens the glyph itself");
}, { mcpLink: true });
