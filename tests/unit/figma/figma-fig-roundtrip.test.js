import { describe, expect, it } from "vitest";
import { serializeFigFile } from "../../../src/canvas/figma/fig-file.js";
import { loadFigmaSchema } from "../../../src/canvas/figma/figma-schema.js";
import { figBytesToVooFile, figBytesToVooFileStreaming } from "../../../src/canvas/figma/figma-to-voo.js";

import { nodeCorners } from "../../../src/canvas/editor/scene_geometry_transform.js";
import { buildFigContainer } from "../../../src/canvas/figma/voo-to-fig.js";

const guid = (localID) => ({ sessionID: 0, localID });

function change(localID, parentLocalID, position, props) {
  return {
    guid: guid(localID),
    ...(parentLocalID === null ? {} : { parentIndex: { guid: guid(parentLocalID), position } }),
    ...props,
  };
}

/**
 * A document written through the real Figma Kiwi schema, then read back. This
 * exercises the .fig container, compression and decoding end to end; only the
 * source of the bytes is synthetic.
 */
async function buildFigBytes(nodeChanges) {
  const schema = await loadFigmaSchema();
  return serializeFigFile({
    version: 106,
    schema,
    message: { nodeChanges },
  });
}

describe(".fig round trip into voo_design", () => {
  it("opens a written .fig file as pages and layers", async () => {
    const bytes = await buildFigBytes([
      change(0, null, "", { type: "DOCUMENT", name: "Doc" }),
      change(1, 0, "!", { type: "CANVAS", name: "Page 1" }),
      change(2, 1, "!", {
        type: "FRAME",
        name: "Home",
        transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
        size: { x: 320, y: 240 },
        fillPaints: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
      }),
      change(3, 2, "!", {
        type: "RECTANGLE",
        name: "Box",
        transform: { m00: 1, m01: 0, m02: 12, m10: 0, m11: 1, m12: 16 },
        size: { x: 80, y: 40 },
        fillPaints: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
      }),
    ]);

    const { vooFile, layerCount, warnings } = await figBytesToVooFile(bytes);
    const home = vooFile.document.pages[0];
    expect(home.sceneDoc.isCanvasRoot).toBe(true);
    const streamed = await figBytesToVooFileStreaming(bytes);
    const streamedDoc = streamed.vooFile.document.pages[0].sceneDoc;
    expect(streamedDoc.isCanvasRoot).toBe(true);
    expect(streamedDoc.nodes.filter((node) => !node.parentId).map((node) => node.name)).toEqual(["Home"]);
    expect(streamedDoc.nodes.find((node) => node.name === "Home").frame).toBe(true);
    const box = home.sceneDoc.nodes.find((node) => node.name === "Box");

    expect(vooFile.document.pages.map((page) => page.label)).toEqual(["Page 1"]);
    // The Home frame container, its background layer, and the Box child layer.
    expect(layerCount).toBe(3);
    const homeFrame = home.sceneDoc.nodes.find((node) => node.name === "Home");
    expect(homeFrame).toBeDefined();
    expect(homeFrame.frame).toBe(true);
    expect(box.parentId).toBe(homeFrame.id);
    expect(warnings).toEqual([]);
    expect({ x: box.x, y: box.y, width: box.width, height: box.height }).toEqual({
      x: 12,
      y: 16,
      width: 80,
      height: 40,
    });
    expect(box.fill).toBe("#ff0000");
  });

  it("reopens edited independent corners and stroke geometry from native bytes", async () => {
    const bytes = await buildFigBytes([
      change(0, null, "", { type: "DOCUMENT" }),
      change(1, 0, "!", { type: "CANVAS" }),
      change(2, 1, "!", {
        type: "RECTANGLE", name: "Panel", size: { x: 80, y: 40 },
        rectangleCornerRadiiIndependent: true, rectangleTopLeftCornerRadius: 6,
        rectangleTopRightCornerRadius: 4, rectangleBottomRightCornerRadius: 2,
        rectangleBottomLeftCornerRadius: 0, strokeAlign: "OUTSIDE", strokeJoin: "BEVEL",
        strokeCap: "SQUARE", dashPattern: [5, 2], miterLimit: 6, strokeWeight: 3,
        strokePaints: [{ type: "SOLID", color: { r: 0, g: 0, b: 1, a: 1 } }],
      }),
    ]);
    const reopen = async (file) => (await figBytesToVooFile(file)).vooFile.document.pages[0].sceneDoc;
    const source = await reopen(bytes);
    const panel = source.nodes.find(node => node.name === "Panel");
    expect(panel.cornerRadius).toEqual({ tl: 6, tr: 4, br: 2, bl: 0 });
    const edited = { ...panel, cornerRadius: { ...panel.cornerRadius, bl: 8 }, strokeDash: [4, 1] };
    const file = buildFigContainer({ ...source, nodes: [edited] }, { version: 106, schema: await loadFigmaSchema() });
    const result = (await reopen(await serializeFigFile(file))).nodes[0];
    expect(result).toMatchObject({
      kind: "rect", cornerRadius: { tl: 6, tr: 4, br: 2, bl: 8 },
      stroke: "#0000ff", strokeWidth: 3, strokeAlign: "outside", strokeJoin: "bevel",
      strokeCap: "square", strokeDash: [4, 1], strokeMiterLimit: 6,
    });
  });

  it("reopens a filled editable path with its separate dotted stroke", async () => {
    const path = {
      id: "curve", kind: "path", name: "Curve", x: 0, y: 0, width: 24, height: 24,
      points: [{ x: 0, y: 0 }, { x: 24, y: 0, out: [0, 4] }, { x: 0, y: 24, in: [3, 0], close: true }],
      fill: "#ff0000", stroke: "#0000ff", strokeWidth: 2, strokeDash: "dotted", strokeCap: "butt",
    };
    const container = buildFigContainer({ nodes: [path] }, { schema: await loadFigmaSchema(), version: 106 });
    const bytes = await serializeFigFile(container);
    const { vooFile } = await figBytesToVooFileStreaming(bytes);
    const layer = vooFile.document.pages[0].sceneDoc.nodes[0];
    expect(layer).toMatchObject({
      kind: "path", pen: true, fill: "#ff0000", stroke: "#0000ff", strokeWidth: 2,
      strokeAlign: "center", strokeCap: "round", strokeDash: [0, 4],
    });
    expect(layer.points[1].out).toEqual([0, 4]);
    expect(layer.points[2].in).toEqual([3, 0]);
  });

  it("preserves world corners through mirrored paths, rotated frames and ordinary groups", async () => {
    const box = (id, kind, x, y, width, height, extra = {}) =>
      ({ id, name: id, kind, x, y, width, height, ...extra });
    const nodes = [
      box("Paper", "rect", 0, 0, 160, 160, { fill: "#ffffff" }),
      box("Outer", "group", 50, 40, 80, 60, { frame: true, rotation: 90 }),
      box("Group", "group", 80, 50, 24, 32, { parentId: "Outer" }),
      box("Inner", "group", 82, 50, 24, 32, { frame: true, parentId: "Group", rotation: -90 }),
      box("Triangle", "path", 88, 62, 12, 8, {
        parentId: "Inner", rotation: 90, flipH: true, fill: "#ff0000",
        points: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 8, close: true }],
      }),
      box("Slanted", "rect", 82, 52, 10, 8, { parentId: "Group", shear: 45, flipV: true }),
    ];
    const container = buildFigContainer({ nodes }, { version: 106, schema: await loadFigmaSchema() });
    const { vooFile } = await figBytesToVooFile(await serializeFigFile(container));
    const restored = vooFile.document.pages[0].sceneDoc.nodes;
    const find = name => restored.find(node => node.name === name);
    const expected = {
      Outer: [[120,30], [120,110], [60,110], [60,30]],
      Group: [[80,50], [104,50], [104,82], [80,82]],
      Inner: [[78,78], [78,54], [110,54], [110,78]],
      Triangle: [[98,72], [98,60], [90,60], [90,72]],
      Slanted: [[86,60], [96,60], [88,52], [78,52]],
    };
    for (const [name, corners] of Object.entries(expected)) {
      nodeCorners(find(name)).forEach(({ x, y }, i) => {
        expect(x, name).toBeCloseTo(corners[i][0], 4);
        expect(y, name).toBeCloseTo(corners[i][1], 4);
      });
    }
    expect(find("Triangle").parentId).toBe(find("Inner").id);
    expect(find("Inner").parentId).toBe(find("Group").id);
    expect(find("Triangle").points.map(({ x, y }) => [x, y])).toEqual([[0, 0], [12, 0], [12, 8]]);
  });

  it("retains subpixel Bezier handles when saving a cropped region as a native vector", async () => {
    const node = {
      id: "detail", name: "detail", kind: "path", x: 8, y: 9, width: 5, height: 4,
      points: [{ x: 0, y: 0, out: [0.124578, 0.345681] }, { x: 5, y: 0 }, { x: 0, y: 4, close: true }],
      fill: "#123456", strokeWidth: 0,
    };
    const container = buildFigContainer({ nodes: [node] }, { version: 106, schema: await loadFigmaSchema() });
    const { vooFile } = await figBytesToVooFile(await serializeFigFile(container));
    const handle = vooFile.document.pages[0].sceneDoc.nodes[0].points[0].out;
    expect(handle[0]).toBeCloseTo(0.124578, 6);
    expect(handle[1]).toBeCloseTo(0.345681, 6);
  });

  it("rejects a .fig file with nothing to map", async () => {
    const bytes = await buildFigBytes([change(0, null, "", { type: "DOCUMENT", name: "Doc" })]);

    await expect(figBytesToVooFile(bytes)).rejects.toThrow("figma-no-layers");
  });
});
