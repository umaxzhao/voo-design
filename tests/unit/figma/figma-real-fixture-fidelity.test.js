// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseFigFile, serializeFigFile } from "../../../src/canvas/figma/fig-file.js";
import { loadFigmaSchema } from "../../../src/canvas/figma/figma-schema.js";
import { figBytesToVooFileStreaming } from "../../../src/canvas/figma/figma-to-voo.js";

const root = join(process.cwd(), "tests/fixtures/roundtrip");

/** Mask/effect/paint totals in the decoded Figma message. */
function sourceStats(message) {
  const stats = { masks: { alpha: 0, outline: 0, luminance: 0 }, drop: 0, inner: 0, paintBlends: 0, strokeBlends: 0 };
  for (const node of message.nodeChanges ?? []) {
    if (!node) continue;
    if (node.mask === true) {
      if (node.maskType === "OUTLINE") stats.masks.outline++;
      else if (node.maskType === "LUMINANCE") stats.masks.luminance++;
      else stats.masks.alpha++;
    }
    for (const effect of Array.isArray(node.effects) ? node.effects : []) {
      if (!effect || effect.visible === false) continue;
      if (effect.type === "DROP_SHADOW") stats.drop++;
      else if (effect.type === "INNER_SHADOW") stats.inner++;
    }
    for (const paint of Array.isArray(node.fillPaints) ? node.fillPaints : []) {
      if (paint && paint.visible !== false && paint.blendMode && paint.blendMode !== "NORMAL") stats.paintBlends++;
    }
    for (const paint of Array.isArray(node.strokePaints) ? node.strokePaints : []) {
      if (paint && paint.visible !== false && paint.blendMode && paint.blendMode !== "NORMAL") stats.strokeBlends++;
    }
  }
  return stats;
}

/** The same totals in the imported VOO document. */
function importedStats(vooFile) {
  const stats = { masks: { alpha: 0, outline: 0, luminance: 0 }, drop: 0, inner: 0, paintBlends: 0, strokeBlends: 0 };
  const document = vooFile.document;
  const nodes = [...(document.nodes ?? [])];
  for (const page of document.pages ?? []) nodes.push(...(page.sceneDoc?.nodes ?? []));
  for (const node of nodes) {
    if (node.maskBase) {
      if (node.maskType === "outline") stats.masks.outline++;
      else if (node.maskType === "luminance") stats.masks.luminance++;
      else stats.masks.alpha++;
    }
    stats.drop += node.effects?.shadows?.length ?? (node.effects?.shadow?.enabled ? 1 : 0);
    stats.inner += node.effects?.innerShadows?.length ?? (node.effects?.innerShadow?.enabled ? 1 : 0);
    if (node.fillBlendMode && node.fillBlendMode !== "source-over") stats.paintBlends++;
    for (const paint of Array.isArray(node.fills) ? node.fills : []) {
      if (paint?.blendMode && paint.blendMode !== "source-over") stats.paintBlends++;
    }
    for (const stroke of Array.isArray(node.strokes) ? node.strokes : []) {
      if (stroke?.blendMode && stroke.blendMode !== "source-over") stats.strokeBlends++;
    }
  }
  return stats;
}

function expectNoLoss(source, imported, label) {
  for (const type of ["alpha", "outline", "luminance"]) {
    expect(imported.masks[type], `${label}: ${type} masks`).toBeGreaterThanOrEqual(source.masks[type]);
  }
  expect(imported.drop, `${label}: drop shadows`).toBeGreaterThanOrEqual(source.drop);
  expect(imported.inner, `${label}: inner shadows`).toBeGreaterThanOrEqual(source.inner);
  expect(imported.paintBlends, `${label}: paint blend modes`).toBeGreaterThanOrEqual(source.paintBlends);
  expect(imported.strokeBlends, `${label}: stroke blend modes`).toBeGreaterThanOrEqual(source.strokeBlends);
}

const guid = (localID) => ({ sessionID: 0, localID });
const identity = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
const solid = (r, g, b, a = 1) => ({ type: "SOLID", color: { r, g, b, a }, opacity: 1, visible: true });
const shadow = (type, radius, x, y) => ({
  type, visible: true, radius, color: { r: 0, g: 0, b: 0, a: 0.5 }, offset: { x, y },
});

/** A real .fig binary (written by the Figma writer) with the three cases. */
async function buildFixture() {
  const schema = await loadFigmaSchema();
  const nodeChanges = [
    { guid: guid(0), type: "DOCUMENT", name: "Doc" },
    { guid: guid(1), type: "CANVAS", name: "Page 1", parentIndex: { guid: guid(0), position: "!" } },
    { guid: guid(2), type: "FRAME", name: "Frame", parentIndex: { guid: guid(1), position: "!" },
      transform: identity, size: { x: 400, y: 300 }, fillPaints: [solid(1, 1, 1)] },
    { guid: guid(3), type: "RECTANGLE", name: "Outline mask", parentIndex: { guid: guid(2), position: "!" },
      mask: true, maskType: "OUTLINE", transform: identity, size: { x: 100, y: 80 },
      fillPaints: [solid(1, 0, 0)], strokePaints: [solid(0, 0, 0)], strokeWeight: 4 },
    { guid: guid(4), type: "RECTANGLE", name: "Masked", parentIndex: { guid: guid(2), position: '"' },
      transform: identity, size: { x: 120, y: 90 }, fillPaints: [solid(0, 1, 0)] },
    { guid: guid(5), type: "RECTANGLE", name: "Multi shadow", parentIndex: { guid: guid(2), position: "#" },
      transform: identity, size: { x: 50, y: 50 }, fillPaints: [solid(0, 0, 1)],
      effects: [shadow("DROP_SHADOW", 8, 2, 3), shadow("DROP_SHADOW", 14, -2, 4),
        shadow("INNER_SHADOW", 5, 1, 1), shadow("INNER_SHADOW", 3, -1, -1)] },
    { guid: guid(9), type: "RECTANGLE", name: "Multi stroke", parentIndex: { guid: guid(2), position: "%" },
      transform: identity, size: { x: 30, y: 30 }, fillPaints: [solid(1, 1, 1)],
      strokePaints: [{ ...solid(0, 0, 0), opacity: 0.8 }, { ...solid(1, 0, 0), blendMode: "SCREEN" }], strokeWeight: 3 },
    { guid: guid(6), type: "RECTANGLE", name: "Multi paint", parentIndex: { guid: guid(2), position: "$" },
      transform: identity, size: { x: 40, y: 40 },
      fillPaints: [{ ...solid(1, 0, 0), blendMode: "MULTIPLY" }, { ...solid(0, 0, 1), blendMode: "SCREEN" }] },
  ];
  return new Uint8Array(await serializeFigFile({ version: 106, schema, message: { nodeChanges } }));
}

describe("real .fig fixtures keep masks, shadows and paint blends", () => {
  for (const name of ["layout-1.fig", "layout-2.fig", "layout-3.fig"]) {
    it(`imports ${name} without losing mask or effect data`, async () => {
      const bytes = new Uint8Array(await readFile(join(root, name)));
      const parsed = await parseFigFile(bytes);
      const source = sourceStats(parsed.message);
      const { vooFile } = await figBytesToVooFileStreaming(bytes);
      expectNoLoss(source, importedStats(vooFile), name);
    });
  }

  it("round-trips a real .fig binary with outline mask, multi shadows and paint blends", async () => {
    const bytes = await buildFixture();
    const parsed = await parseFigFile(bytes);
    const source = sourceStats(parsed.message);
    expect(source).toMatchObject({ drop: 2, inner: 2, paintBlends: 2, strokeBlends: 1 });
    expect(source.masks.outline).toBe(1);
    const { vooFile } = await figBytesToVooFileStreaming(bytes);
    const imported = importedStats(vooFile);
    expectNoLoss(source, imported, "fixture");
    expect(imported.masks.outline).toBeGreaterThanOrEqual(1);
    expect(imported.drop).toBeGreaterThanOrEqual(2);
    expect(imported.inner).toBeGreaterThanOrEqual(2);
  });
});
