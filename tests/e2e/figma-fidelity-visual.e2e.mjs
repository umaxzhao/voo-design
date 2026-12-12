// Visual acceptance for Figma import fidelity: outline mask, several drop
// and inner shadows, and per-paint blend modes, rendered by the real editor.
// Run: node tests/e2e/figma-fidelity-visual.e2e.mjs
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { serializeFigFile } from "../../src/canvas/figma/fig-file.js";
import { loadFigmaSchema } from "../../src/canvas/figma/figma-schema.js";

const guid = (localID) => ({ sessionID: 0, localID });
const identity = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
const solid = (r, g, b, a = 1) => ({ type: "SOLID", color: { r, g, b, a }, opacity: 1, visible: true });
const shadow = (type, radius, x, y, color) => ({ type, visible: true, radius, color, offset: { x, y } });
const node = (id, parent, position, props) => ({
  guid: guid(id), ...(parent === null ? {} : { parentIndex: { guid: guid(parent), position } }), ...props,
});

async function fidelityFigBytes() {
  const schema = await loadFigmaSchema();
  const nodeChanges = [
    node(0, null, "", { type: "DOCUMENT", name: "Doc" }),
    node(1, 0, "!", { type: "CANVAS", name: "Page 1" }),
    // A Figma mask clips every later sibling, so each case gets its own frame.
    node(2, 1, "!", { type: "FRAME", name: "Mask frame", transform: identity, size: { x: 160, y: 140 }, fillPaints: [solid(1, 1, 1)] }),
    node(3, 2, "!", { type: "RECTANGLE", name: "Outline mask", mask: true, maskType: "OUTLINE",
      transform: { ...identity, m02: 20, m12: 20 }, size: { x: 100, y: 80 },
      fillPaints: [solid(1, 0, 0)], strokePaints: [solid(0, 0, 0)], strokeWeight: 8 }),
    node(4, 2, '"', { type: "RECTANGLE", name: "Masked green", transform: { ...identity, m02: 20, m12: 20 },
      size: { x: 100, y: 80 }, fillPaints: [solid(0, 1, 0)] }),
    node(7, 1, '"', { type: "FRAME", name: "Shadow frame", transform: { ...identity, m02: 160 }, size: { x: 140, y: 140 }, fillPaints: [solid(1, 1, 1)] }),
    node(5, 7, "!", { type: "RECTANGLE", name: "Multi shadow", transform: { ...identity, m02: 30, m12: 30 }, size: { x: 60, y: 60 }, fillPaints: [solid(0, 0, 1)],
      effects: [
        shadow("DROP_SHADOW", 0, 24, 0, { r: 0, g: 0, b: 0, a: 1 }),
        shadow("DROP_SHADOW", 0, 0, 24, { r: 1, g: 0, b: 0, a: 1 }),
        shadow("INNER_SHADOW", 2, 12, 12, { r: 1, g: 1, b: 0, a: 1 }),
        shadow("INNER_SHADOW", 2, -12, -12, { r: 0, g: 1, b: 1, a: 1 }),
      ] }),
    node(8, 1, "#", { type: "FRAME", name: "Paint frame", transform: { ...identity, m02: 300 }, size: { x: 100, y: 140 }, fillPaints: [solid(1, 1, 1)] }),
    node(6, 8, "!", { type: "RECTANGLE", name: "Dual paint", transform: { ...identity, m02: 10, m12: 30 }, size: { x: 80, y: 80 },
      fillPaints: [{ ...solid(1, 0, 0), blendMode: "MULTIPLY" }, { ...solid(0, 0, 1), blendMode: "SCREEN" }] }),
  ];
  return new Uint8Array(await serializeFigFile({ version: 106, schema, message: { nodeChanges } }));
}

const fig = await fidelityFigBytes();
let result;
await withEditorBrowser(async ({ page }) => {
  page.setDefaultTimeout(120000);
  await page.route("http://voo.local/fidelity.fig",
    (route) => route.fulfill({ body: Buffer.from(fig), headers: { "Access-Control-Allow-Origin": "*" } }));
  await page.evaluate(async () => {
    const bytes = new Uint8Array(await (await fetch("http://voo.local/fidelity.fig")).arrayBuffer());
    const { openVooProject } = await import("/src/canvas/store/project_io.js");
    await openVooProject({ fileOrPath: new File([bytes], "fidelity.fig") });
  });
  await page.getByTestId("design-editor").waitFor();
  await page.waitForFunction(() => window.__vooEditor?.getDocument()?.nodes?.length > 0);
  await page.evaluate(() => document.fonts.ready);
  result = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const doc = engine.getDocument();
    const png = await engine.exportFullResPng();
    const { exportSvgNodes } = await import("/src/canvas/editor/editor-svg-resources.js");
    return { png, svg: exportSvgNodes(doc.nodes, {}), width: doc.width, height: doc.height };
  });
}, { openDocument: false, mcpLink: false });

const png = PNG.sync.read(Buffer.from(result.png.split(",")[1], "base64"));
const at = (x, y) => {
  const i = (Math.round(y) * png.width + Math.round(x)) * 4;
  return [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]];
};
const region = (x0, y0, x1, y1, predicate) => {
  let count = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (predicate(at(x, y))) count++;
  return count;
};
const redish = ([r, g, b, a]) => a > 200 && r > 150 && g < 80 && b < 80;
const greenish = ([r, g, b, a]) => a > 200 && g > 120 && r < 100 && b < 100;
const blackish = ([r, g, b, a]) => a > 200 && r < 40 && g < 40 && b < 40;
const blueish = ([r, g, b, a]) => a > 200 && b > 150 && r < 80 && g < 80;
const magentaish = ([r, g, b, a]) => a > 200 && r > 150 && b > 150 && g < 80;

assert.equal(region(20, 20, 120, 100, redish), 0, "outline mask must not paint its fill");
assert.equal(greenish(at(70, 60)), false, "outline mask interior must stay unmasked");
assert.ok(region(20, 20, 120, 100, greenish) > 40, "outline mask ring must mask");
assert.ok(region(214, 30, 275, 90, blackish) > 20, "first drop shadow");
assert.ok(region(190, 54, 251, 115, redish) > 20, "second drop shadow");
assert.ok(region(190, 30, 250, 90, ([r, g, b, a]) => a > 200 && r > 150 && g > 150 && b < 80) > 5, "first inner shadow");
assert.ok(region(190, 30, 250, 90, ([r, g, b, a]) => a > 200 && r < 80 && g > 150 && b > 150) > 5, "second inner shadow");
assert.ok(magentaish(at(350, 70)), "two paints must composite (multiply then screen)");
assert.equal(blueish(at(350, 70)), false, "the top paint alone must not be the result");

// The SVG export must describe the same semantics.
const maskStart = result.svg.indexOf('<mask id="chain-clip-0"');
const maskBlock = result.svg.slice(maskStart, result.svg.indexOf("</mask>", maskStart));
assert.match(maskBlock, /fill="none"/);
assert.match(maskBlock, /stroke="#000000"/);
assert.doesNotMatch(maskBlock, /fill="#ff0000"/);
assert.match(result.svg, /data-voo-raster="true"/, "effect nodes rasterize through the canvas painter");
assert.match(result.svg, /mix-blend-mode:multiply/);
assert.match(result.svg, /mix-blend-mode:screen/);
console.log("figma fidelity visual acceptance: PASS");
