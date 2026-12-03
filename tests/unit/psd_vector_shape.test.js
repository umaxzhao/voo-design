import { beforeAll, describe, it, expect } from "vitest";
import { initializeCanvas, readPsd, writePsd } from "ag-psd";
import { psdBytesToVooFile } from "../../src/canvas/store/psd_to_voo.js";
import { buildPsd } from "../../src/canvas/editor/psd_export.js";
import { formatSaveLosses } from "../../src/canvas/store/save_formats.js";

import { editablePsdVectorShape, psdVectorMaskDataUrl } from "../../src/canvas/store/psd-vector-shape.js";

const knot = (x, y, incoming = [x, y], outgoing = [x, y]) => ({
  linked: false, points: [...incoming, x, y, ...outgoing],
});
const path = {
  fillRule: "non-zero", operation: "combine", open: false,
  knots: [knot(4, 3, [4, 3], [6, 3]), knot(12, 5, [11, 4]), knot(8, 12)],
};
const shape = {
  name: "Editable path", vectorMask: { paths: [path] },
  vectorFill: { type: "color", color: { r: 64, g: 128, b: 192 } },
};

describe("PSD closed RGB shapes", () => {
  beforeAll(() => {
    const imageData = (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) });
    initializeCanvas(() => { throw new Error("unexpected canvas allocation"); }, imageData);
  });

  it("opens encoded knots and their independent handles as editable pen geometry without a pixel cache", () => {
    const bytes = writePsd({ width: 16, height: 16, children: [shape] });
    expect(readPsd(bytes, { useImageData: true }).children[0].imageData).toBeUndefined();
    const file = psdBytesToVooFile(bytes);
    expect(file.document.nodes).toHaveLength(1);
    const [layer] = file.document.nodes;
    expect(layer).toMatchObject({ kind: "path", pen: true, name: "Editable path", fill: "#4080c0",
      fillRule: "nonzero", x: 4, y: 3, width: 8, height: 9, strokeWidth: 0 });
    expect(layer.points[0].out).toEqual([2, 0]);
    expect(layer.points[1].in).toEqual([-1, -1]);
    expect(layer.points[2].close).toBe(true);
    expect(Object.keys(file.images)).toHaveLength(0);
  });

  it("retains the raster fallback for compound or inverted masks and cached stroked shapes", () => {
    const cachedShape = { ...shape, imageData: { width: 16, height: 16 } };
    expect(editablePsdVectorShape({ ...shape, vectorMask: { paths: [path, path] } })).toBeNull();
    expect(editablePsdVectorShape({ ...shape, vectorMask: { paths: [path], invert: true } })).toBeNull();
    expect(editablePsdVectorShape({ ...cachedShape, vectorStroke: { strokeEnabled: true } })).toBeNull();
    expect(psdVectorMaskDataUrl(cachedShape)).toBeNull();
    expect(psdVectorMaskDataUrl({ ...cachedShape, vectorFill: undefined, mask: { fromVectorData: true } })).toBeNull();
  });

  it("retains original linked handles and releases only a knot whose tangent was broken", () => {
    const linked = { ...path, knots: [
      { ...knot(4, 3, [2, 2], [8, 5]), linked: true },
      knot(12, 5, [11, 4], [15, 8]),
      { ...knot(8, 12), linked: true },
    ] };
    const bytes = writePsd({ width: 16, height: 16, children: [{ ...shape, vectorMask: { paths: [linked] } }] });
    const [node] = psdBytesToVooFile(bytes).document.nodes;
    const flags = points => {
      const doc = { width: 32, height: 32, nodes: [{ ...node, fill: "#ca2042", width: node.width * 2, points }] };
      const native = writePsd(buildPsd({ doc, renderNode: () => ({}) }));
      return readPsd(native, { useImageData: true }).children[0].vectorMask.paths[0].knots.map(knot => knot.linked);
    };
    expect(flags(node.points)).toEqual([true, false, true]);
    const edit = out => node.points.map((point, index) => index ? point : { ...point, out });
    expect(flags(edit([6, 3]))).toEqual([true, false, true]);
    expect(flags(edit([6, 1]))).toEqual([false, false, true]);
    expect(flags(edit([-6, -3]))).toEqual([false, false, true]);
    expect(flags(edit(null))).toEqual([false, false, true]);
  });

  it("writes the edited closed curve as native knots with its current placement and solid fill", () => {
    const editable = editablePsdVectorShape(shape);
    const node = { ...editable, x: 8, y: 6, width: editable.width * 2, fill: "#1268a4" };
    const doc = { width: 64, height: 64, nodes: [node] };
    const layers = sceneDoc => formatSaveLosses("psd", { sceneDoc, pageCount: 1 });
    const psd = buildPsd({ doc, renderNode: () => ({ imageData: {
      width: 16, height: 10, data: new Uint8ClampedArray(16 * 10 * 4),
    } }) });
    const [native] = readPsd(writePsd(psd), { useImageData: true, skipThumbnail: true }).children;
    expect(native.vectorMask?.paths[0]).toMatchObject({
      open: false, fillRule: "non-zero", knots: [
        { points: [8, 6, 8, 6, 12, 6] },
        { points: [22, 7, 24, 8, 24, 8] },
        { points: [16, 15, 16, 15, 16, 15] },
      ],
    });
    expect(native.vectorFill).toEqual({ type: "color", color: { r: 18, g: 104, b: 164 } });
    expect(native.imageData.width).toBe(16);
    expect(layers(doc)).toEqual([]);
    for (const patch of [{ rotation: 12 }, { stroke: "#f00", strokeWidth: 2 }, { fills: [{}] },
      { points: node.points.map(p => ({ ...p, close: false })) }]) {
      expect(layers({ ...doc, nodes: [{ ...node, ...patch }] })).toEqual([
        { key: "psd.save.lossRasterized", params: { count: 1 } },
      ]);
    }
  });
});
