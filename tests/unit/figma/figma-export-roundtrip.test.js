// @vitest-environment node
import { it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { figBytesToVooFileStreaming, figmaMessageToPages } from "../../../src/canvas/figma/figma-to-voo.js";
import { buildFigContainer, figSaveLosses } from "../../../src/canvas/figma/voo-to-fig.js";
import { createFigmaExportTemplate, loadFigmaSchema } from "../../../src/canvas/figma/figma-schema.js";
import { encodeBinarySchema, encodeKiwiMessage } from "../../../src/canvas/figma/fig-kiwi-writer.js";
import { collectFigmaImageAssets } from "../../../src/canvas/figma/figma-image-assets.js";
import { parseGradient } from "../../../src/canvas/color_picker/gradient_fill.js";
import { parseFigFile, serializeFigArchive, serializeFigFile } from "../../../src/canvas/figma/fig-file.js";

const summary = (doc) => (doc.nodes ?? []).map((n) => `${n.name}:${n.kind}:${n.blendMode ?? "source-over"}`).sort();

it("round-trips layout-1.fig", async () => {
  const fixture = join(process.cwd(), "tests/fixtures/roundtrip/layout-1.fig");
  const first = (await figBytesToVooFileStreaming(new Uint8Array(await readFile(fixture)))).vooFile;
  const container = buildFigContainer(first.document, await createFigmaExportTemplate());
  const second = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(summary(second.document)).toEqual(summary(first.document));
});

it("round-trips layout-2.fig", async () => {
  const fixture = join(process.cwd(), "tests/fixtures/roundtrip/layout-2.fig");
  const first = (await figBytesToVooFileStreaming(new Uint8Array(await readFile(fixture)))).vooFile;
  const container = buildFigContainer(first.document, await createFigmaExportTemplate());
  const second = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(summary(second.document)).toEqual(summary(first.document));
});

it("round-trips layout-3.fig", async () => {
  const f = join(process.cwd(), "tests/fixtures/roundtrip", "layout-3.fig");
  const a = (await figBytesToVooFileStreaming(new Uint8Array(await readFile(f)))).vooFile;
  const b = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer(a.document, await createFigmaExportTemplate()))))).vooFile;
  expect(summary(b.document)).toEqual(summary(a.document));
});

it("keeps a frame's background paint on the frame through the save path", async () => {
  const doc = { backgroundColor: "#ffffff", nodes: [
    { id: "card", name: "Card", kind: "group", isFrame: true, x: 0, y: 0, width: 200, height: 120 },
    { id: "bg", parentId: "card", name: "Card Background", kind: "rect", isFrameBackground: true, x: 0, y: 0, width: 200, height: 120, fill: "#3366cc" },
    { id: "title", parentId: "card", name: "Title", kind: "rect", x: 10, y: 10, width: 50, height: 20, fill: "#ffffff" },
  ] };
  const container = buildFigContainer(doc, await createFigmaExportTemplate());
  const frame = container.message.nodeChanges.find((n) => n.name === "Card");
  expect(frame.type).toBe("FRAME");
  expect(frame.fillPaints?.[0]?.color).toMatchObject({ r: 0x33 / 255, g: 0x66 / 255, b: 0xcc / 255 });
  // The background is the frame's own paint, not a sibling layer.
  expect(container.message.nodeChanges.some((n) => n.name === "Card Background")).toBe(false);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  const background = back.document.nodes.find((n) => n.isFrameBackground);
  expect(background).toMatchObject({ name: "Card Background", kind: "rect", fill: "#3366cc" });
  expect(back.document.nodes.filter((n) => !n.parentId)).toHaveLength(1);
});

it("keeps a frame's image background through the save path", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 6, 6, 6]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const hashHex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  const image = { hash, hashHex, bytes, name: "cover" };
  const assets = new Map([["cover", image]]);
  const doc = { nodes: [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 200, height: 120 },
    { id: "bg", parentId: "f", name: "Frame Background", kind: "image", isFrameBackground: true, x: 0, y: 0, width: 200, height: 120,
      imageId: "cover", fill: "data:image/png;base64,iVBORw0KGgo=", imageScaleMode: "tile", imageTileScale: 2 },
  ] };
  const container = buildFigContainer(doc, await createFigmaExportTemplate(), { imageAssets: assets });
  const frame = container.message.nodeChanges.find((n) => n.name === "Frame");
  // The background image is the frame's own paint, with its asset and sampling style.
  expect(frame.fillPaints?.[0]).toMatchObject({ type: "IMAGE", image: { hash }, scale: 2, imageScaleMode: "TILE" });
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "Frame", images: assets }))).vooFile;
  expect(back.document.nodes.find((n) => n.isFrameBackground)).toMatchObject({ kind: "image", imageId: `img-${hashHex}`, imageScaleMode: "tile", imageTileScale: 2 });
});

it("keeps an ellipse's arc through the save path", async () => {
  const nodes = [{ id: "e", name: "E", kind: "ellipse", x: 0, y: 0, width: 100, height: 60, fill: "#ff0000",
    arcStart: 30, arcSweep: 120, arcInnerRadius: 0.5 }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const ellipse = container.message.nodeChanges.find((n) => n.name === "E");
  expect(ellipse.type).toBe("ELLIPSE");
  expect(ellipse.arcData.startingAngle).toBeCloseTo(Math.PI / 6, 5);
  expect(ellipse.arcData.endingAngle).toBeCloseTo(Math.PI * 5 / 6, 5);
  expect(ellipse.arcData.innerRadius).toBeCloseTo(0.5, 5);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  const reopened = back.document.nodes.find((n) => n.name === "E");
  expect(reopened).toMatchObject({ kind: "ellipse" });
  expect(reopened.arcStart).toBeCloseTo(30, 5);
  expect(reopened.arcSweep).toBeCloseTo(120, 5);
  expect(reopened.arcInnerRadius).toBeCloseTo(0.5, 5);
  // A plain ellipse keeps no arc fields.
  const plain = buildFigContainer({ nodes: [{ ...nodes[0], arcStart: 0, arcSweep: 360, arcInnerRadius: 0 }] }, await createFigmaExportTemplate());
  expect(plain.message.nodeChanges.find((n) => n.name === "E").arcData).toBeUndefined();
});

it("reads a native ellipse arc", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "ELLIPSE",
    arcData: { startingAngle: Math.PI / 2, endingAngle: Math.PI, innerRadius: 0.25 } })] }, new Map());
  expect(out.pages[0].nodes[0]).toMatchObject({ kind: "ellipse", arcStart: 90, arcInnerRadius: 0.25 });
  expect(out.pages[0].nodes[0].arcSweep).toBeCloseTo(90, 5);
  // A full ring with no inner radius stays a plain ellipse.
  const plain = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "ELLIPSE",
    arcData: { startingAngle: 0, endingAngle: Math.PI * 2, innerRadius: 0 } })] }, new Map());
  expect(plain.pages[0].nodes[0].arcStart).toBeUndefined();
  expect(plain.pages[0].nodes[0].arcSweep).toBeUndefined();
});

it("keeps blend modes through export", async () => {
  const doc = { backgroundColor: "#ffffff", nodes: [
    { id: "a", name: "Card", kind: "group", x: 0, y: 0, width: 320, height: 200, isFrame: true },
    { id: "b", name: "Accent", kind: "rect", parentId: "a", x: 10, y: 10, width: 80, height: 40, fill: "#3478ed", blendMode: "multiply" },
    { id: "c", name: "Badge", kind: "ellipse", parentId: "a", x: 120, y: 20, width: 40, height: 40, fill: "#e59bd9", blendMode: "screen" },
  ] };
  const container = buildFigContainer(doc, await createFigmaExportTemplate());
  const changed = container.message.nodeChanges.filter((n) => ["Accent", "Badge"].includes(n.name));
  expect(changed.map((n) => [n.name, n.blendMode])).toEqual([["Accent", "MULTIPLY"], ["Badge", "SCREEN"]]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  const blends = (back.document.nodes ?? []).filter((n) => ["Accent", "Badge"].includes(n.name)).map((n) => [n.name, n.blendMode]);
  expect(blends).toEqual([["Accent", "multiply"], ["Badge", "screen"]]);
});

it.each([["fill", "FILL"], ["fit", "FIT"], ["tile", "TILE"], ["crop", "STRETCH"]])("keeps the %s image scale mode through the save path", async (mode, native) => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const hashHex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  const image = { hash, hashHex, bytes, name: "cover" };
  const crop = [0.5, 0, 0, 0.5, 0.25, 0.25];
  const doc = { backgroundColor: "#ffffff", nodes: [
    { id: "img", kind: "image", imageId: "cover", name: "Cover", x: 0, y: 0, width: 80, height: 60, visible: true,
      imageScaleMode: mode, imageTileScale: 2, imageTransform: crop },
  ] };
  const assets = new Map([["cover", image]]);
  const container = buildFigContainer(doc, await createFigmaExportTemplate(), { imageAssets: assets });
  expect(container.message.nodeChanges.at(-1).fillPaints[0].imageScaleMode).toBe(native);
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "Cover", images: assets }))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ imageScaleMode: mode, ...(mode === "tile" ? { imageTileScale: 2 } : {}) });
  // Only a manual crop keeps the sampling matrix; only a tile keeps its scale.
  if (mode === "crop") expect(back.document.nodes[0].imageTransform).toEqual(crop);
  else expect(back.document.nodes[0].imageTransform).toBeUndefined();
  if (mode !== "tile") expect(back.document.nodes[0].imageTileScale).toBeUndefined();
});

it("keeps each paint's scale mode in a stacked image fill", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 8, 7]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const hashHex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  const image = { hash, hashHex, bytes, name: "cover" };
  const paint = (imageScaleMode, blendMode, extra = {}) => ({ fill: "transparent", imageId: "cover", imageScaleMode, opacity: 1, visible: true, blendMode, ...extra });
  const doc = { backgroundColor: "#ffffff", nodes: [
    { id: "multi", kind: "image", imageId: "cover", name: "Multi", x: 0, y: 0, width: 80, height: 60, visible: true, blendMode: "screen",
      fills: [paint("fit", "multiply"), paint("tile", "screen", { imageTileScale: 2 })] },
  ] };
  const container = buildFigContainer(doc, await createFigmaExportTemplate(), { imageAssets: new Map([["cover", image]]) });
  expect(container.message.nodeChanges.at(-1).fillPaints.map((p) => [p.imageScaleMode, p.blendMode, p.scale])).toEqual([["FIT", "MULTIPLY", undefined], ["TILE", "SCREEN", 2]]);
  const archive = await serializeFigArchive(container, { name: "Multi", images: new Map([["cover", image]]) });
  const back = (await figBytesToVooFileStreaming(archive)).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ blendMode: "screen" });
  expect(back.document.nodes[0].fills.map((p) => [p.imageScaleMode, p.blendMode, p.imageTileScale])).toEqual([["fit", "multiply", undefined], ["tile", "screen", 2]]);
});

it("keeps an image fill's native rotation through the save path", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 4, 5, 6, 7]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const hashHex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  const image = { hash, hashHex, bytes, name: "cover" };
  const doc = { backgroundColor: "#ffffff", nodes: [
    { id: "img", kind: "image", imageId: "cover", name: "Rotated", x: 0, y: 0, width: 80, height: 60, visible: true,
      imageScaleMode: "fill", imageRotation: 90 },
  ] };
  const assets = new Map([["cover", image]]);
  const container = buildFigContainer(doc, await createFigmaExportTemplate(), { imageAssets: assets });
  expect(container.message.nodeChanges.at(-1).fillPaints[0].rotation).toBe(90);
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "Rotated", images: assets }))).vooFile;
  expect(back.document.nodes[0].imageRotation).toBe(90);
});

it("keeps an image fill's native filters through the save path", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7, 7]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const hashHex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  const image = { hash, hashHex, bytes, name: "cover" };
  const adjustments = { exposure: { enabled: true, value: 1 }, contrast: { enabled: true, value: 50 }, brightness: { enabled: true, value: -20 } };
  const doc = { backgroundColor: "#ffffff", nodes: [
    { id: "img", kind: "image", imageId: "cover", name: "Filtered", x: 0, y: 0, width: 80, height: 60, visible: true, adjustments },
  ] };
  const assets = new Map([["cover", image]]);
  const container = buildFigContainer(doc, await createFigmaExportTemplate(), { imageAssets: assets });
  expect(container.message.nodeChanges.at(-1).fillPaints[0].paintFilter).toEqual({ exposure: 0.5, contrast: 0.5, brightness: -0.2 });
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "Filtered", images: assets }))).vooFile;
  const kept = back.document.nodes[0].adjustments;
  expect(kept.exposure.value).toBeCloseTo(1, 5);
  expect(kept.contrast.value).toBeCloseTo(50, 4);
  expect(kept.brightness.value).toBeCloseTo(-20, 4);
});

it.each(["union", "subtract", "intersect", "exclude"])("exports the %s Boolean result as path geometry", async (operation) => {
  const square = (x, y, w = 100, h = 100) => ({ type: "rect", x, y, w, h });
  const node = { id: "combined", kind: "boolean", name: "Combined", operation,
    x: 0, y: 0, width: 150, height: 140, fill: "#ffffff", sources: [square(0, 0), square(50, 40)] };
  const container = buildFigContainer({ nodes: [node] }, await createFigmaExportTemplate());
  const layer = container.message.nodeChanges.find((n) => n.name === "Combined");
  expect(layer).toMatchObject({ type: "VECTOR" });
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ kind: "path", pen: true, fill: "#ffffff", fillRule: "evenodd" });
  expect(back.document.nodes[0].points.length).toBeGreaterThan(3);
});

it("keeps auto-layout container and child sizing", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 200,
      autoLayout: { direction: "horizontal", gap: 12, crossGap: 8, padding: { left: 10, top: 20, right: 30, bottom: 40 },
        justifyContent: "space-between", alignItems: "center", widthMode: "hug", heightMode: "fixed", wrap: true } },
    { id: "c", name: "Child", kind: "rect", parentId: "f", x: 0, y: 0, width: 50, height: 50, fill: "#ff0000", layoutGrow: 1, layoutAlign: "stretch" },
  ];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const [frame, child] = back.document.nodes;
  expect(frame.autoLayout).toMatchObject({ direction: "horizontal", gap: 12, crossGap: 8, padding: { left: 10, top: 20, right: 30, bottom: 40 },
    justifyContent: "space-between", alignItems: "center", widthMode: "hug", heightMode: "fixed", wrap: true });
  expect(child).toMatchObject({ layoutGrow: 1, layoutAlign: "stretch" });
});

it("keeps a wrapped auto-layout's line distribution", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 200,
      autoLayout: { direction: "horizontal", gap: 12, wrap: true, alignContent: "space-between",
        padding: { left: 0, top: 0, right: 0, bottom: 0 } } },
  ];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const frame = container.message.nodeChanges.find((n) => n.name === "Frame");
  expect(frame.stackCounterAlignContent).toBe("SPACE_BETWEEN");
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0].autoLayout).toMatchObject({ wrap: true, alignContent: "space-between" });
});

it("keeps pin constraints of a frame child", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 200 },
    { id: "c", name: "Child", kind: "rect", parentId: "f", x: 10, y: 10, width: 50, height: 50, fill: "#ff0000", constraints: { horizontal: "right", vertical: "bottom" } },
    { id: "s", name: "Stretch", kind: "rect", parentId: "f", x: 10, y: 80, width: 50, height: 50, fill: "#00ff00", constraints: { horizontal: "leftRight", vertical: "topBottom" } },
  ];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const byName = Object.fromEntries(back.document.nodes.map((n) => [n.name, n.constraints]));
  expect(byName.Child).toEqual({ horizontal: "right", vertical: "bottom" });
  expect(byName.Stretch).toEqual({ horizontal: "leftRight", vertical: "topBottom" });
});

it("keeps stroke align/dash, shadows and corner smoothing", async () => {
  const shadow = { enabled: true, color: "#123456", blur: 6, spread: 1, offsetX: 2, offsetY: 3, opacity: 40 };
  const nodes = [
    { id: "r", name: "Box", kind: "rect", x: 0, y: 0, width: 80, height: 40, fill: "#3478ed", stroke: "#00ff00", strokeWidth: 2,
      strokeAlign: "outside", strokeDash: [5, 2], effects: { shadow },
      effectsInner: undefined, cornerRadius: { tl: 6, tr: 4, br: 2, bl: 0 }, cornerSmoothing: 0.6 },
  ];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const node = back.document.nodes[0];
  expect(node).toMatchObject({ strokeAlign: "outside", strokeDash: [5, 2], cornerRadius: { tl: 6, tr: 4, br: 2, bl: 0 } });
  // Native smoothing is a float32, so compare it approximately.
  expect(node.cornerSmoothing).toBeCloseTo(0.6, 5);
  expect(node.effects.shadows[0]).toMatchObject({ color: "#123456", blur: 6, spread: 1, offsetX: 2, offsetY: 3, opacity: 40 });
});

it("keeps a vector network's handles and a luminance image mask", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 4, 4, 4]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const image = { hash, hashHex: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), bytes, name: "cover" };
  const nodes = [
    { id: "g", name: "Group", kind: "group", x: 0, y: 0, width: 120, height: 120 },
    { id: "m", name: "Mask", kind: "rect", parentId: "g", x: 0, y: 0, width: 100, height: 100, fill: "#000000", maskBase: true, maskType: "luminance" },
    { id: "i", name: "Photo", kind: "image", parentId: "g", x: 10, y: 10, width: 80, height: 80, imageId: "cover", clipTo: "m" },
    { id: "p", name: "Curve", kind: "path", x: 200, y: 0, width: 100, height: 80, fill: "#ff0000",
      points: [{ x: 0, y: 0 }, { x: 100, y: 0, out: [0, 50] }, { x: 100, y: 80, in: [0, -30], close: true }] },
  ];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate(), { imageAssets: new Map([["cover", image]]) });
  expect(container.message.nodeChanges.find((n) => n.name === "Mask")).toMatchObject({ mask: true, maskType: "LUMINANCE" });
  const archive = await serializeFigArchive(container, { name: "Mask", images: new Map([["cover", image]]) });
  const back = (await figBytesToVooFileStreaming(archive)).vooFile;
  const byName = Object.fromEntries(back.document.nodes.map((n) => [n.name, n]));
  expect(byName.Mask).toMatchObject({ maskBase: true, maskType: "luminance" });
  expect(byName.Photo.clipTo).toBe(byName.Mask.id);
  expect(byName.Curve.points).toEqual([{ x: 0, y: 0, in: null, out: null, close: false },
    { x: 100, y: 0, in: null, out: [0, 50], close: false }, { x: 100, y: 80, in: [0, -30], out: null, close: true }]);
});

it("stores identical blob bytes once", async () => {
  const curve = (id) => ({ id, name: id, kind: "path", x: 0, y: 0, width: 100, height: 80, fill: "#ff0000",
    points: [{ x: 0, y: 0 }, { x: 100, y: 0, out: [0, 50] }, { x: 100, y: 80, in: [0, -30], close: true }] });
  const container = buildFigContainer({ nodes: [curve("a"), curve("b"), curve("c")] }, await createFigmaExportTemplate());
  const contents = container.message.blobs.map((b) => Buffer.from(b.bytes).toString("base64"));
  expect(contents.length).toBe(2);
  expect(new Set(contents).size).toBe(contents.length);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes.map((n) => n.points.length)).toEqual([3, 3, 3]);
});

it("keeps the exact clip set when a mask is written below its clipped layer", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 200 },
    { id: "photo", name: "Photo", kind: "rect", parentId: "f", x: 10, y: 10, width: 50, height: 50, fill: "#00ff00", clipTo: "mask" },
    { id: "other", name: "Other", kind: "rect", parentId: "f", x: 70, y: 10, width: 50, height: 50, fill: "#0000ff" },
    { id: "mask", name: "Mask", kind: "rect", parentId: "f", x: 10, y: 10, width: 50, height: 50, fill: "#000000", maskBase: true },
    // above the mask but not clipped by it: it must stay unclipped
    { id: "free", name: "Free", kind: "rect", parentId: "f", x: 130, y: 10, width: 30, height: 30, fill: "#ff0000" },
  ];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const order = container.message.nodeChanges.map((n) => n.name);
  expect(order.indexOf("Mask")).toBeLessThan(order.indexOf("Photo"));
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  const byName = Object.fromEntries(back.document.nodes.map((n) => [n.name, n]));
  expect(byName.Photo.clipTo).toBe(byName.Mask.id);
  expect(byName.Other.clipTo ?? null).toBeNull();
  expect(byName.Free.clipTo ?? null).toBeNull();
  // Relative order of the unclipped layers is unchanged.
  expect(back.document.nodes.filter((n) => n.name !== "Photo").map((n) => n.name)).toEqual(["Frame", "Other", "Clip", "Mask", "Free"]);
});

it("keeps component instance overrides", async () => {
  const guid = (localID) => ({ sessionID: 0, localID });
  const change = (localID, parent, position, props) => ({ guid: guid(localID), ...(parent == null ? {} : { parentIndex: { guid: guid(parent), position } }), ...props });
  const box = (x, y, w, h) => ({ transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y }, size: { x: w, y: h } });
  const records = [
    change(0, null, "", { type: "DOCUMENT", name: "Doc" }),
    change(1, 0, "!", { type: "CANVAS", name: "Page 1" }),
    change(10, 1, "!", { type: "SYMBOL", name: "Master", ...box(0, 0, 100, 60) }),
    change(11, 10, "!", { type: "RECTANGLE", name: "Box", ...box(0, 0, 40, 30), fillPaints: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }] }),
    change(12, 10, "\"", { type: "TEXT", name: "Label", ...box(0, 40, 80, 16), fontSize: 12, textData: { characters: "Original" }, fillPaints: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }] }),
    change(20, 1, "\"", { type: "INSTANCE", name: "Instance", ...box(200, 0, 100, 60), symbolData: { symbolID: guid(10), uniformScaleFactor: 1,
      symbolOverrides: [
        { guidPath: { guids: [guid(12)] }, textData: { characters: "Override" } },
        { guidPath: { guids: [guid(11)] }, fillPaints: [{ type: "SOLID", color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }], opacity: 0.5, visible: false, size: { x: 30, y: 20 } },
      ] } }),
  ];
  const bytes = await serializeFigFile({ version: 106, schema: await loadFigmaSchema(), message: { nodeChanges: records } });
  const first = (await figBytesToVooFileStreaming(new Uint8Array(bytes))).vooFile;
  const read = (doc) => {
    const host = doc.nodes.find((n) => n.name === "Instance");
    return Object.fromEntries(doc.nodes.filter((n) => ["Box", "Label"].includes(n.name) && n.parentId === host.id)
      .map((n) => [n.name, { fill: n.fill, text: n.text, opacity: n.opacity, visible: n.visible, width: n.width, height: n.height }]));
  };
  const expected = { Box: { fill: "#0000ff", opacity: 0.5, visible: false, width: 30, height: 20 }, Label: { text: "Override" } };
  expect(read(first.document)).toMatchObject(expected);
  const second = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer(first.document, await createFigmaExportTemplate()))))).vooFile;
  expect(read(second.document)).toMatchObject(expected);
});

it("warns instead of silently dropping children of an unknown node type", async () => {
  const guid = (localID) => ({ sessionID: 0, localID });
  const change = (localID, parent, position, props) => ({ guid: guid(localID), ...(parent == null ? {} : { parentIndex: { guid: guid(parent), position } }), ...props });
  const box = { transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }, size: { x: 100, y: 60 } };
  const records = [
    change(0, null, "", { type: "DOCUMENT", name: "Doc" }),
    change(1, 0, "!", { type: "CANVAS", name: "Page 1" }),
    change(10, 1, "!", { type: "STAMP", name: "Future", ...box }),
    change(11, 10, "!", { type: "RECTANGLE", name: "Inside", ...box, size: { x: 40, y: 30 } }),
  ];
  const bytes = await serializeFigFile({ version: 999, schema: await loadFigmaSchema(), message: { nodeChanges: records } });
  const out = await figBytesToVooFileStreaming(new Uint8Array(bytes));
  expect(out.vooFile.document.nodes.map((n) => n.name)).toContain("Future");
  expect(out.warnings.map((w) => w.message)).toEqual(expect.arrayContaining(["approximated:STAMP", "unsupported-children:STAMP"]));
});

it("keeps a message field the mapper does not know", async () => {
  const schema = structuredClone(await loadFigmaSchema());
  const nodeChange = schema.definitions.find((d) => d.name === "NodeChange");
  const freeId = Math.max(...nodeChange.fields.map((f) => f.value)) + 1;
  nodeChange.fields.push({ name: "futureField", type: -6, isArray: false, value: freeId });
  const guid = (localID) => ({ sessionID: 0, localID });
  const bytes = await serializeFigFile({ version: 106, schema, message: { nodeChanges: [
    { guid: guid(0), type: "DOCUMENT", name: "Doc", futureField: "kept" },
    { guid: guid(1), parentIndex: { guid: guid(0), position: "!" }, type: "CANVAS", name: "Page" },
  ] } });
  expect((await parseFigFile(new Uint8Array(bytes))).message.nodeChanges[0].futureField).toBe("kept");
});

it("rejects a truncated container with a clear error", async () => {
  const schema = await loadFigmaSchema();
  const good = await serializeFigFile({ version: 106, schema, message: { nodeChanges: [
    { guid: { sessionID: 0, localID: 0 }, type: "DOCUMENT", name: "Doc" },
  ] } });
  for (const cut of [8, 10, 11]) {
    await expect(figBytesToVooFileStreaming(good.slice(0, cut))).rejects.toThrow(/fig-kiwi: truncated/i);
  }
  await expect(figBytesToVooFileStreaming(good.slice(0, 12))).rejects.toThrow(/expected schema \+ data chunks/i);
});

it("adds the ordering field to an older source schema without reusing an id", async () => {
  const schema = structuredClone(await loadFigmaSchema());
  const message = schema.definitions.find((d) => d.name === "Message");
  const ordering = message.fields.find((f) => f.name === "nodeChangeOrder").value;
  message.fields = message.fields.filter((f) => f.name !== "nodeChangeOrder");
  // An older file may already use the id a newer schema gave the ordering field.
  message.fields.push({ name: "legacyField", type: -6, isArray: false, value: ordering });
  const template = await createFigmaExportTemplate({ version: 106, schema, message: {} });
  const fields = template.schema.definitions.find((d) => d.name === "Message").fields;
  expect(fields.some((f) => f.name === "nodeChangeOrder")).toBe(true);
  expect(new Set(fields.map((f) => f.value)).size).toBe(fields.length);
});

const oldGuid = (localID) => ({ sessionID: 0, localID });
const oldDoc = () => ({ guid: oldGuid(0), type: "DOCUMENT", name: "Doc" });
const oldCanvas = () => ({ guid: oldGuid(1), parentIndex: { guid: oldGuid(0), position: "!" }, type: "CANVAS", name: "Page" });
const oldNode = (patch = {}) => ({
  guid: oldGuid(2), parentIndex: { guid: oldGuid(1), position: "!" }, type: "RECTANGLE", name: "Node",
  transform: { m00: 1, m01: 0, m02: 5, m10: 0, m11: 1, m12: 6 }, size: { x: 100, y: 60 }, ...patch,
});

it.each([
  ["no size", { size: undefined }, { width: 1, height: 1 }],
  ["no transform", { transform: undefined }, { x: 0, y: 0 }],
  ["no parent", { parentIndex: undefined }, {}],
  ["no name", { name: undefined }, { name: "Layer" }],
  ["a non-object size", { size: { x: "100", y: "60" } }, { width: 1, height: 1 }],
  ["effects as an object", { effects: { type: "DROP_SHADOW" } }, { name: "Node" }],
])("maps an old node with %s", (_, patch, expected) => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode(patch)] }, new Map());
  expect(out.pages[0].nodes[0]).toMatchObject(expected);
});

it("keeps an unknown node type as an approximation with a warning", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: 16 })] }, new Map());
  expect(out.pages[0].nodes[0]).toMatchObject({ name: "Node" });
  // The numeric enum value is kept so the warning names what was seen.
  expect(out.warnings.map((w) => w.message)).toContain("approximated:16");
});

it("warns when a vector has no blobs and a text node has no content", () => {
  const vector = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "VECTOR", fillGeometry: [{ commandsBlob: 0, windingRule: "NONZERO" }] })] }, new Map());
  expect(vector.warnings.map((w) => w.message)).toContain("approximated:VECTOR");
  const text = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT" })] }, new Map());
  expect(text.warnings.map((w) => w.message)).toContain("text-content-missing");
});

it("keeps text font, line height, letter and paragraph spacing", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 120, height: 20, text: "Hi", fontSize: 16, fill: "#000000",
    fontFamily: "Inter", fontWeight: "700", italic: true, lineHeight: 1.5, letterSpacing: 2, paragraphSpacing: 12, underline: true }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ fontWeight: "700", italic: true, lineHeight: 1.5, letterSpacing: 2, paragraphSpacing: 12, underline: true });
});

it("keeps a fixed text box's width and horizontal align", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi there world", fontSize: 16, fill: "#000000", boxWidth: 200, align: "center" }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  // A fixed box exports as HEIGHT auto-resize, so its width comes back as the wrap width.
  expect(back.document.nodes[0]).toMatchObject({ boxWidth: 200, align: "center" });
});

it("keeps sibling order inside groups stable across round trips", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 300, fill: "#ffffff" },
    { id: "a", name: "A", kind: "rect", parentId: "f", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000" },
    { id: "g", name: "G", kind: "group", parentId: "f", x: 20, y: 0, width: 100, height: 100 },
    { id: "b", name: "B", kind: "rect", parentId: "g", x: 20, y: 0, width: 10, height: 10, fill: "#00ff00" },
    { id: "c", name: "C", kind: "ellipse", parentId: "g", x: 40, y: 0, width: 10, height: 10, fill: "#0000ff" },
    { id: "d", name: "D", kind: "rect", parentId: "f", x: 60, y: 0, width: 10, height: 10, fill: "#ffff00" },
    { id: "e", name: "E", kind: "rect", parentId: "f", x: 80, y: 0, width: 10, height: 10, fill: "#ff00ff", visible: false },
  ];
  const read = async (doc) => (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer(doc, await createFigmaExportTemplate()))))).vooFile.document;
  const namesUnder = (doc, parentName) => {
    const parent = doc.nodes.find((n) => n.name === parentName);
    return doc.nodes.filter((n) => n.parentId === parent.id).map((n) => n.name);
  };
  const once = await read({ nodes, width: 300, height: 300 });
  const twice = await read(once);
  expect(namesUnder(once, "G")).toEqual(["B", "C"]);
  expect(namesUnder(twice, "G")).toEqual(["B", "C"]);
  // The frame's own fill becomes one background layer and is never duplicated.
  expect(namesUnder(twice, "Frame")).toEqual(["Frame Background", "A", "G", "D", "E"]);
});

it("assigns the same unique ids when a document is exported twice", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 300 },
    { id: "a", name: "A", kind: "rect", parentId: "f", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000" },
    { id: "g", name: "G", kind: "group", parentId: "f", x: 20, y: 0, width: 100, height: 100 },
    { id: "b", name: "B", kind: "text", parentId: "g", x: 20, y: 0, width: 50, height: 10, text: "Hi", fontSize: 12 },
    { id: "c", name: "C", kind: "path", parentId: "g", x: 40, y: 0, width: 10, height: 10, fill: "#0000ff", points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10, close: true }] },
  ];
  const guids = async () => (await parseFigFile(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))
    .message.nodeChanges.map((n) => `${n.guid.sessionID}:${n.guid.localID}`);
  const first = await guids();
  expect(new Set(first).size).toBe(first.length);
  expect(await guids()).toEqual(first);
});

it("omits layer fields equal to the reader's defaults", async () => {
  const nodes = [
    { id: "r", name: "Plain", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000" },
    { id: "m", name: "Marked", kind: "rect", x: 20, y: 0, width: 10, height: 10, fill: "#00ff00", opacity: 0.5, visible: false, blendMode: "screen" },
  ];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const plain = container.message.nodeChanges.find((n) => n.name === "Plain");
  for (const field of ["visible", "opacity", "blendMode", "strokeWeight"]) expect(plain).not.toHaveProperty(field);
  expect(container.message.nodeChanges.find((n) => n.name === "Marked")).toMatchObject({ visible: false, opacity: 0.5, blendMode: "SCREEN" });
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes.find((n) => n.name === "Marked")).toMatchObject({ visible: false, opacity: 0.5, blendMode: "screen" });
});

it("never writes NaN or undefined for a layer with missing fields", async () => {
  const nodes = [{ id: "n", name: "Partial", kind: "rect", opacity: NaN, layoutAlign: "baseline", x: undefined, y: undefined }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const bad = [];
  const walk = (value, path) => {
    if (value === null || value === undefined) { bad.push(`${path}=${value}`); return; }
    if (typeof value === "number" && !Number.isFinite(value)) { bad.push(`${path}=${value}`); return; }
    if (typeof value === "string" && (value === "undefined" || value === "null")) { bad.push(`${path}=${value}`); return; }
    if (Array.isArray(value)) { value.forEach((item, index) => walk(item, `${path}[${index}]`)); return; }
    if (typeof value === "object") for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`);
  };
  walk(container.message, "msg");
  expect(bad).toEqual([]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ x: 0, y: 0, opacity: 1 });
});

it("keeps newlines, emoji and RTL text", async () => {
  const samples = ["line one\nline two\n", "🙂 emoji 👍🏽 family 👨‍👩‍👧", "مرحبا بالعالم", "RTL 123 مرحبا mixed"];
  const nodes = samples.map((text, i) => ({ id: "t" + i, name: "T" + i, kind: "text", x: 0, y: i * 20, width: 100, height: 20, text, fontSize: 14, fill: "#000000" }));
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes.map((n) => n.text)).toEqual(samples);
});

// 20k layers: ~2s alone, over the 5s default under the full suite's parallel load.
it("reads a large document back whole", { timeout: 30_000 }, async () => {
  const frames = 10, perFrame = 2000;
  const nodes = [];
  for (let f = 0; f < frames; f++) nodes.push({ id: "f" + f, name: "Frame" + f, kind: "group", isFrame: true, x: f * 100, y: 0, width: 2000, height: 2000 });
  for (let i = 0; i < frames * perFrame; i++) nodes.push({ id: "n" + i, name: "N" + i, kind: "rect", parentId: "f" + (i % frames),
    x: (i % 100) * 10, y: Math.floor(i / 100) * 10, width: 8, height: 8, fill: "#3478ed" });
  const bytes = await serializeFigFile(buildFigContainer({ backgroundColor: "#ffffff", nodes }, await createFigmaExportTemplate()));
  expect((await parseFigFile(bytes)).message.nodeChanges.length).toBe(nodes.length + 2);
  const back = await figBytesToVooFileStreaming(bytes);
  expect(back.vooFile.document.nodes.length).toBe(nodes.length);
  expect(back.warnings).toEqual([]);
});

it("reads an uncompressed container as well as a compressed one", async () => {
  const guid = (localID) => ({ sessionID: 0, localID });
  const message = { nodeChanges: [
    { guid: guid(0), type: "DOCUMENT", name: "Doc" },
    { guid: guid(1), parentIndex: { guid: guid(0), position: "!" }, type: "CANVAS", name: "Page" },
    { guid: guid(2), parentIndex: { guid: guid(1), position: "!" }, type: "RECTANGLE", name: "Box",
      transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }, size: { x: 10, y: 10 } },
  ] };
  const schema = await loadFigmaSchema();
  const schemaBytes = encodeBinarySchema(schema);
  const messageBytes = encodeKiwiMessage(schema, "Message", message);
  const magic = new TextEncoder().encode("fig-kiwi");
  const raw = new Uint8Array(magic.length + 4 + 4 + schemaBytes.length + 4 + messageBytes.length);
  const view = new DataView(raw.buffer);
  raw.set(magic, 0); view.setUint32(8, 106, true);
  view.setUint32(12, schemaBytes.length, true); raw.set(schemaBytes, 16);
  view.setUint32(16 + schemaBytes.length, messageBytes.length, true); raw.set(messageBytes, 20 + schemaBytes.length);
  const parsed = await parseFigFile(raw);
  expect(parsed.message.nodeChanges).toHaveLength(3);
  expect((await figBytesToVooFileStreaming(raw)).vooFile.document.nodes.map((n) => n.name)).toContain("Box");
  // The compressed container is much smaller for the same content.
  expect((await serializeFigFile(parsed)).length).toBeLessThan(raw.length / 2);
});

it("falls back to a readable font and keeps the text layout", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 120, height: 20, text: "Hello", fontSize: 16, fill: "#000000",
    fontFamily: "'MissingFontXYZ', serif", fontWeight: "700", italic: true, boxWidth: 120, align: "center", lineHeight: 1.5, letterSpacing: 1 }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const node = back.document.nodes[0];
  // The requested family stays first in the stack, with a generic fallback after it.
  expect(node.fontFamily.startsWith("'MissingFontXYZ'")).toBe(true);
  expect(node.fontFamily.endsWith("sans-serif")).toBe(true);
  expect(node).toMatchObject({ fontMissing: true, boxWidth: 120, align: "center", lineHeight: 1.5, letterSpacing: 1, fontSize: 16, fontWeight: "700", italic: true });
});

it("keeps a layer's locked and hidden state", async () => {
  const nodes = [
    { id: "l", name: "Locked", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000", locked: true },
    { id: "h", name: "Hidden", kind: "rect", x: 20, y: 0, width: 10, height: 10, fill: "#00ff00", visible: false },
    { id: "g", name: "Group", kind: "group", x: 0, y: 40, width: 100, height: 100, locked: true, visible: false },
    { id: "c1", name: "C1", kind: "rect", parentId: "g", x: 0, y: 40, width: 10, height: 10, fill: "#0000ff", locked: true },
    { id: "c2", name: "C2", kind: "rect", parentId: "g", x: 20, y: 40, width: 10, height: 10, fill: "#ffff00", visible: false },
  ];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const byName = Object.fromEntries(back.document.nodes.map((n) => [n.name, n]));
  expect(byName.Locked.locked).toBe(true);
  expect(byName.Hidden.visible).toBe(false);
  // A locked, hidden group keeps both flags, and its children keep their own.
  expect(byName.Group).toMatchObject({ locked: true, visible: false });
  expect(byName.C1).toMatchObject({ locked: true, visible: true });
  expect(byName.C2).toMatchObject({ visible: false });
});

it("keeps same-named layers as separate nodes", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 300 },
    { id: "a", name: "Same", kind: "rect", parentId: "f", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000" },
    { id: "b", name: "Same", kind: "rect", parentId: "f", x: 20, y: 0, width: 20, height: 20, fill: "#00ff00" },
    { id: "g", name: "Group", kind: "group", parentId: "f", x: 0, y: 100, width: 50, height: 50 },
    { id: "c", name: "Same", kind: "ellipse", parentId: "g", x: 0, y: 100, width: 30, height: 30, fill: "#0000ff" },
  ];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const same = back.document.nodes.filter((n) => n.name === "Same");
  expect(same).toHaveLength(3);
  expect(new Set(same.map((n) => n.id)).size).toBe(3);
  expect(same.map((n) => [n.kind, n.width])).toEqual([["rect", 10], ["rect", 20], ["ellipse", 30]]);
});

it("applies an override through a nested instance and keeps it", async () => {
  const guid = (localID) => ({ sessionID: 0, localID });
  const change = (localID, parent, position, props) => ({ guid: guid(localID), ...(parent == null ? {} : { parentIndex: { guid: guid(parent), position } }), ...props });
  const box = (x, y, w, h) => ({ transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y }, size: { x: w, y: h } });
  const records = [
    change(0, null, "", { type: "DOCUMENT", name: "Doc" }),
    change(1, 0, "!", { type: "CANVAS", name: "Page 1" }),
    change(10, 1, "!", { type: "SYMBOL", name: "MasterA", ...box(0, 0, 100, 60) }),
    change(13, 10, "!", { type: "INSTANCE", name: "Nested", ...box(0, 0, 100, 60), symbolData: { symbolID: guid(30), uniformScaleFactor: 1 } }),
    change(30, 1, "\"", { type: "SYMBOL", name: "MasterB", ...box(0, 0, 100, 60) }),
    change(31, 30, "!", { type: "TEXT", name: "Label", ...box(0, 0, 80, 16), fontSize: 12, textData: { characters: "Original" } }),
    change(32, 30, "\"", { type: "RECTANGLE", name: "Keep", ...box(0, 20, 20, 20), fillPaints: [{ type: "SOLID", color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 1, visible: true }] }),
    change(20, 1, "#", { type: "INSTANCE", name: "Host", ...box(200, 0, 100, 60), symbolData: { symbolID: guid(10), uniformScaleFactor: 1,
      symbolOverrides: [{ guidPath: { guids: [guid(13), guid(31)] }, textData: { characters: "NestedOverride" } }] } }),
  ];
  const labels = async (bytes) => ((await figBytesToVooFileStreaming(bytes)).vooFile.document.nodes.filter((n) => n.name === "Label").map((n) => n.text));
  const keepFills = async (bytes) => ((await figBytesToVooFileStreaming(bytes)).vooFile.document.nodes.filter((n) => n.name === "Keep").map((n) => n.fill));
  const bytes = await serializeFigFile({ version: 106, schema: await loadFigmaSchema(), message: { nodeChanges: records } });
  const first = await labels(new Uint8Array(bytes));
  expect(first).toContain("NestedOverride");
  // A layer the instance does not override keeps the master's style.
  // The master layer plus one copy per expanded instance.
  expect(await keepFills(new Uint8Array(bytes))).toEqual(["#00ff00", "#00ff00", "#00ff00"]);
  const second = await labels(new Uint8Array(await serializeFigFile(buildFigContainer((await figBytesToVooFileStreaming(new Uint8Array(bytes))).vooFile.document, await createFigmaExportTemplate()))));
  expect(second).toEqual(first);
});

it("keeps a Boolean result's id stable and its references intact", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 300 },
    { id: "bool", name: "Combined", kind: "boolean", parentId: "f", operation: "subtract", x: 0, y: 0, width: 100, height: 100, fill: "#ff0000", maskBase: true, maskType: "luminance",
      sources: [{ type: "rect", x: 0, y: 0, w: 100, h: 100 }, { type: "rect", x: 25, y: 25, w: 50, h: 50 }] },
    { id: "photo", name: "Photo", kind: "rect", parentId: "f", x: 10, y: 10, width: 80, height: 80, fill: "#00ff00", clipTo: "bool" },
  ];
  const guids = async () => (await buildFigContainer({ nodes }, await createFigmaExportTemplate()))
    .message.nodeChanges.map((n) => `${n.guid.sessionID}:${n.guid.localID}:${n.name}`);
  // Exporting twice assigns the same ids to the same layers.
  expect(await guids()).toEqual(await guids());
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile.document;
  const combined = back.nodes.find((n) => n.name === "Combined");
  expect(combined).toMatchObject({ kind: "path", maskBase: true, maskType: "luminance" });
  expect(back.nodes.find((n) => n.name === "Photo").clipTo).toBe(combined.id);
});

it("keeps a noise effect and the blur fields", async () => {
  const noise = { opacity: 0.5, size: 6, density: 0.25, seed: 7, color: "#112233", secondaryColor: "#445566", blendMode: "multiply" };
  const nodes = [{ id: "n", name: "Noise", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000", noise, layerBlur: 2.5, backgroundBlur: 1.5 }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ noise, layerBlur: 2.5, backgroundBlur: 1.5 });
});

it("keeps several inner shadows and their fields", async () => {
  const inner = (blur, extra = {}) => ({ enabled: true, color: "#000000", blur, spread: 1, offsetX: 1, offsetY: 2, opacity: 50, ...extra });
  const nodes = [{ id: "n", name: "Effects", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000",
    effects: { innerShadows: [inner(2), inner(6, { color: "#ff0000", offsetX: -1 })] } }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const shadows = back.document.nodes[0].effects.innerShadows;
  expect(shadows.map((s) => [s.blur, s.color, s.offsetX, s.spread, s.opacity])).toEqual([[2, "#000000", 1, 1, 50], [6, "#ff0000", -1, 1, 50]]);
  expect(back.document.nodes[0].effects.innerShadow.blur).toBe(2);
});

it("keeps background blur with layer opacity", async () => {
  const nodes = [{ id: "n", name: "Glass", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000", opacity: 0.5, backgroundBlur: 3, layerBlur: 2 }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ opacity: 0.5, backgroundBlur: 3, layerBlur: 2 });
});

it("warns when per-character text styles cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    textData: { characters: "AB", characterStyleIDs: [0, 1], styleOverrideTable: [{}, {}] } })] }, new Map());
  // The characters and the first style survive; the mixed styles do not.
  expect(out.pages[0].nodes[0].text).toBe("AB");
  expect(out.warnings.map((w) => w.message)).toContain("text-styles-dropped");
});

it("keeps a text's gradient fill and stroke", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16,
    fill: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)", stroke: "#00ff00", strokeWidth: 2 }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const node = back.document.nodes[0];
  expect(node.fill.startsWith("linear-gradient")).toBe(true);
  expect(node).toMatchObject({ stroke: "#00ff00", strokeWidth: 2 });
});

it("keeps a text shadow's opacity through the save path", async () => {
  const shadow = { enabled: true, color: "#ff000080", blur: 4, offsetX: 2, offsetY: 3 };
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", shadow }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const effect = container.message.nodeChanges.find((n) => n.name === "T").effects[0];
  expect(effect.color.a).toBeCloseTo(0.5, 2);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  // The text shadow field has no opacity of its own, so the alpha rides the colour.
  expect(back.document.nodes[0].shadow).toMatchObject({ color: "#ff000080", blur: 4, offsetX: 2, offsetY: 3 });
});

it("keeps a text shadow alongside its stroke", async () => {
  const shadow = { enabled: true, color: "#ff0000", blur: 4, offsetX: 2, offsetY: 3 };
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", shadow, stroke: "#00ff00", strokeWidth: 2 }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const node = back.document.nodes[0];
  expect(node.stroke).toBe("#00ff00");
  // Text renders its own shadow field, so the shadow returns there.
  expect(node.shadow).toMatchObject({ color: "#ff0000", blur: 4, offsetX: 2, offsetY: 3 });
  // The shadow is written once, not added again on the next export.
  const twice = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer(back.document, await createFigmaExportTemplate()))))).vooFile;
  expect(twice.document.nodes[0].shadow).toMatchObject({ color: "#ff0000", blur: 4 });
  expect(twice.document.nodes[0].effects?.shadows?.length ?? 0).toBe(0);
});

it.each([["upper", "UPPER"], ["lower", "LOWER"], ["title", "TITLE"]])("keeps the %s text case and underline", async (textCase, native) => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "hi there", fontSize: 16, fill: "#000000", textCase, underline: true, boxWidth: 180 }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  expect(container.message.nodeChanges.at(-1)).toMatchObject({ textCase: native, textDecoration: "UNDERLINE" });
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ textCase, underline: true, boxWidth: 180 });
});

it("reads line height in every native unit", () => {
  const page = (lineHeight) => figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    fontSize: 16, textData: { characters: "Hi" }, lineHeight })] }, new Map()).pages[0].nodes[0];
  expect(page({ value: 150, units: "PERCENT" }).lineHeight).toBe(1.5);
  expect(page({ value: 24, units: "PIXELS" }).lineHeight).toBe(1.5);
  expect(page({ value: 1.5, units: "RAW" }).lineHeight).toBe(1.5);
  // AUTO means the font default, which the editor stores as its default ratio.
  expect(page({ units: "AUTO" }).lineHeight).toBe(1.25);
});

it.each([-10, -2, 0, 2.5, 40])("keeps letter spacing %s on auto-width text", async (letterSpacing) => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", letterSpacing, boxWidth: 0 }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ letterSpacing, boxWidth: 0 });
});

it("keeps a text highlight behind its fill", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", highlight: "#ffff00" }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ fill: "#000000", highlight: "#ffff00" });
});

it("warns when a hyperlink or interaction cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(),
    oldNode({ type: "TEXT", textData: { characters: "Hi" }, hyperlink: { url: "https://example.com" } }),
    oldNode({ guid: oldGuid(3), name: "Hotspot", prototypeInteractions: [{ trigger: { type: "ON_CLICK" } }] })] }, new Map());
  expect(out.pages[0].nodes.map((n) => n.name)).toEqual(["Node", "Hotspot"]);
  expect(out.warnings.map((w) => w.message)).toEqual(expect.arrayContaining(["hyperlink-dropped", "interactions-dropped"]));
});

it("warns when text truncation cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(),
    oldNode({ type: "TEXT", textData: { characters: "Hi" }, size: { x: 80, y: 20 }, textAutoResize: "TRUNCATE", maxLines: 2 })] }, new Map());
  // The fixed box and the text survive; the truncation mode does not.
  expect(out.pages[0].nodes[0]).toMatchObject({ text: "Hi", boxWidth: 80 });
  expect(out.warnings.map((w) => w.message)).toContain("text-truncation-dropped");
});

it("keeps space-around and stretch when the schema knows them", async () => {
  const schema = structuredClone(await loadFigmaSchema());
  schema.definitions.find((d) => d.name === "StackJustify").fields.push({ name: "SPACE_AROUND", type: 0, isArray: false, value: 6 });
  schema.definitions.find((d) => d.name === "StackJustify").fields.push({ name: "SPACE_EVENLY_CSS", type: 0, isArray: false, value: 7 });
  schema.definitions.find((d) => d.name === "StackAlign").fields.push({ name: "STRETCH", type: 0, isArray: false, value: 4 });
  const frame = (id, justifyContent) => ({ id, name: id, kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 200,
    autoLayout: { direction: "horizontal", gap: 4, padding: 8, justifyContent, alignItems: "stretch", widthMode: "fixed", heightMode: "fixed" } });
  const nodes = [frame("Around", "space-around"), frame("Evenly", "space-evenly")];
  const template = await createFigmaExportTemplate({ version: 106, schema, message: {} });
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, template))))).vooFile;
  expect(back.document.nodes[0].autoLayout).toMatchObject({ justifyContent: "space-around", alignItems: "stretch" });
  expect(back.document.nodes[1].autoLayout).toMatchObject({ justifyContent: "space-evenly" });
  // With the bundled (older) schema the nearest values are written instead of failing.
  const raw = buildFigContainer({ nodes }, await createFigmaExportTemplate()).message.nodeChanges.find((n) => n.name === "Around");
  expect(raw.stackPrimaryAlignItems).toBe("SPACE_EVENLY");
  expect(raw.stackCounterAlignItems).toBe("MIN");
});

it("keeps ruler guides and warns about layout grids", async () => {
  const guides = [{ id: "g1", type: "v", pos: 120 }, { id: "g2", type: "h", pos: 40 }];
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000" }];
  const container = buildFigContainer({ nodes, guides }, await createFigmaExportTemplate());
  const canvas = container.message.nodeChanges.find((n) => n.type === "CANVAS");
  expect(canvas.guides).toEqual([{ axis: "X", offset: 120 }, { axis: "Y", offset: 40 }]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.guides.map((g) => [g.type, g.pos])).toEqual([["v", 120], ["h", 40]]);
  const grids = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ layoutGrids: [{ pattern: "GRID" }] })] }, new Map());
  expect(grids.warnings.map((w) => w.message)).toContain("layout-grids-dropped");
});

it("keeps a layer's export presets", async () => {
  const presets = [{ id: "p1", type: "image/png", scale: 2, suffix: "@2x" }, { id: "p2", type: "image/jpeg", scale: 1, quality: "0.8" },
    { id: "p3", type: "image/png", scale: 3, suffix: "-opaque", transparent: false }];
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000", exportPresets: presets }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  expect(container.message.nodeChanges.at(-1).exportSettings).toEqual([
    { suffix: "@2x", imageType: "PNG", constraint: { type: "CONTENT_SCALE", value: 2 } },
    { suffix: "", imageType: "JPEG", constraint: { type: "CONTENT_SCALE", value: 1 }, quality: 0.8 },
    { suffix: "-opaque", imageType: "PNG", constraint: { type: "CONTENT_SCALE", value: 3 }, backgroundType: "SOLID" },
  ]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0].exportPresets).toMatchObject([
    { type: "image/png", scale: 2, suffix: "@2x" },
    { type: "image/jpeg", scale: 1, quality: "0.8" },
    { type: "image/png", scale: 3, suffix: "-opaque", transparent: false },
  ]);
});

it("keeps blend and opacity per layer inside groups", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 300, opacity: 0.5, blendMode: "multiply" },
    { id: "g", name: "Inner", kind: "group", parentId: "f", x: 0, y: 0, width: 100, height: 100, opacity: 0.5, blendMode: "screen" },
    { id: "c1", name: "C1", kind: "rect", parentId: "g", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000", opacity: 0.25, blendMode: "overlay" },
    { id: "c2", name: "C2", kind: "rect", parentId: "g", x: 20, y: 0, width: 10, height: 10, fill: "#00ff00" },
  ];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const byName = Object.fromEntries(back.document.nodes.map((n) => [n.name, n]));
  expect(byName.Frame).toMatchObject({ blendMode: "multiply", opacity: 0.5 });
  expect(byName.Inner).toMatchObject({ blendMode: "screen", opacity: 0.5 });
  // A child keeps its own values instead of inheriting the group's.
  expect(byName.C1).toMatchObject({ blendMode: "overlay", opacity: 0.25 });
  expect(byName.C2).toMatchObject({ blendMode: "source-over", opacity: 1 });
});

it("keeps effects on an image fill layer", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 6, 6, 6]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const image = { hash, hashHex: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), bytes, name: "cover" };
  const shadow = (blur) => ({ enabled: true, color: "#000000", blur, spread: 0, offsetX: 1, offsetY: 2, opacity: 50 });
  const nodes = [{ id: "n", name: "Photo", kind: "image", imageId: "cover", x: 0, y: 0, width: 80, height: 60,
    imageScaleMode: "crop", imageTransform: [0.5, 0, 0, 0.5, 0.25, 0.25],
    effects: { shadows: [shadow(4), shadow(8)], innerShadows: [shadow(2)] }, layerBlur: 2 }];
  const assets = new Map([["cover", image]]);
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate(), { imageAssets: assets });
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "x", images: assets }))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ imageScaleMode: "crop", imageTransform: [0.5, 0, 0, 0.5, 0.25, 0.25], layerBlur: 2 });
  expect(back.document.nodes[0].effects.shadows.map((s) => s.blur)).toEqual([4, 8]);
  expect(back.document.nodes[0].effects.innerShadows.map((s) => s.blur)).toEqual([2]);
});

it("keeps every numeric font weight and italic", async () => {
  const weights = ["100", "200", "300", "500", "600", "700", "800", "900"];
  const nodes = weights.flatMap((weight, i) => [
    { id: `w${i}`, name: `W${weight}`, kind: "text", x: 0, y: i * 20, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", fontFamily: "Inter", fontWeight: weight },
    { id: `i${i}`, name: `I${weight}`, kind: "text", x: 120, y: i * 20, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", fontFamily: "Inter", fontWeight: weight, italic: true },
  ]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const byName = Object.fromEntries(back.document.nodes.map((n) => [n.name, n]));
  for (const weight of weights) {
    expect(byName[`W${weight}`].fontWeight).toBe(weight);
    expect(byName[`I${weight}`]).toMatchObject({ fontWeight: weight, italic: true });
  }
});

it("keeps line height and paragraph spacing together and warns about indent", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 120, height: 20, text: "a\nb", fontSize: 16, fill: "#000000", lineHeight: 1.5, paragraphSpacing: 12, boxWidth: 120 }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ lineHeight: 1.5, paragraphSpacing: 12, boxWidth: 120 });
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT", textData: { characters: "a\nb" }, paragraphIndent: 20 })] }, new Map());
  expect(out.warnings.map((w) => w.message)).toContain("paragraph-indent-dropped");
});

it("warns when a vertical text align cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT", textData: { characters: "Hi" },
    textAlignHorizontal: "RIGHT", textAlignVertical: "CENTER", size: { x: 80, y: 20 }, textAutoResize: "HEIGHT" })] }, new Map());
  // Horizontal align and the wrapping box survive; vertical align does not.
  expect(out.pages[0].nodes[0]).toMatchObject({ align: "right", boxWidth: 80 });
  expect(out.warnings.map((w) => w.message)).toContain("text-vertical-align-dropped");
});

it("keeps stacked stroke paints", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ff0000", stroke: "#000000", strokeWidth: 2,
    strokes: [{ stroke: "#000000", strokeWidth: 2 }, { stroke: "#0000ff", strokeWidth: 2, strokeOpacity: 0.5, blendMode: "multiply" }] }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  expect(container.message.nodeChanges.at(-1).strokePaints).toEqual([
    { type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true, blendMode: "NORMAL" },
    { type: "SOLID", color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 0.5, visible: true, blendMode: "MULTIPLY" },
  ]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0].strokes).toMatchObject([{ stroke: "#000000" }, { stroke: "#0000ff", strokeOpacity: 0.5, blendMode: "multiply" }]);
});

it("keeps a gradient primary stroke", async () => {
  const gradient = "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)";
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ff0000", stroke: gradient, strokeWidth: 3 }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  expect(container.message.nodeChanges.at(-1).strokePaints[0].type).toBe("GRADIENT_LINEAR");
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0].stroke.startsWith("linear-gradient")).toBe(true);
  expect(back.document.nodes[0].strokeWidth).toBe(3);
});

it("keeps a primary stroke's opacity", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ff0000", stroke: "#0000ff", strokeWidth: 2, strokeOpacity: 0.3 }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  expect(container.message.nodeChanges.at(-1).strokePaints).toEqual([{ type: "SOLID", color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 0.3, visible: true, blendMode: "NORMAL" }]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ stroke: "#0000ff", strokeWidth: 2 });
  // Native paint opacity is a float32, so compare it approximately.
  expect(back.document.nodes[0].strokeOpacity).toBeCloseTo(0.3, 5);
});

it("export[s] a negative dash segment as a dash", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ff0000", stroke: "#000000", strokeWidth: 2, strokeDash: [4, -3] }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  // Canvas setLineDash rejects negative lengths; sizes are absolute.
  expect(container.message.nodeChanges.at(-1).dashPattern).toEqual([4, 3]);
});

it("keeps a flipped rect as flipped", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 10, y: 10, width: 80, height: 60, fill: "#ff0000", flipH: true }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  // A mirror cannot be expressed as a rotation: flipH keeps its meaning,
  // and the same box comes back.
  expect(back.document.nodes[0]).toMatchObject({ flipH: true, width: 80, height: 60 });
  // The page is re-based at its content bounds, so compare the corner, not x/y.
  expect(back.document.nodes[0].x + back.document.nodes[0].width).toBe(80);
  expect(back.document.nodes[0].y).toBe(0);
});

it("keeps a repeating gradient's stops", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50,
    fill: "repeating-linear-gradient(45deg, #ff0000 0%, #0000ff 100%)" }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  expect(container.message.nodeChanges.at(-1).fillPaints[0].type).toBe("GRADIENT_LINEAR");
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(String(back.document.nodes[0].fill)).toContain("#ff0000");
  expect(String(back.document.nodes[0].fill)).toContain("#0000ff");
});

it("keeps a gradient's length stops as fractions", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50,
    fill: "linear-gradient(90deg, #ff0000 0 10px, #0000ff 10px 20px)" }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(String(back.document.nodes[0].fill)).toContain("#ff0000");
  expect(String(back.document.nodes[0].fill)).toContain("#0000ff");
});

it("keeps a text shadow apart from its effect shadows", async () => {
  const shadow = { enabled: true, color: "#ff0000", blur: 4, offsetX: 2, offsetY: 3 };
  const effect = { enabled: true, color: "#0000ff", blur: 8, spread: 0, offsetX: 0, offsetY: 0, opacity: 50 };
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", shadow, effects: { shadows: [effect] } }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  const node = back.document.nodes[0];
  expect(node.shadow).toMatchObject({ color: "#ff0000", blur: 4, offsetX: 2, offsetY: 3 });
  // The text shadow leaves the effect list; only the blue effect remains there.
  expect(node.effects.shadows.map((s) => [s.color, s.blur])).toEqual([["#0000ff", 8]]);
  expect(node.effects.shadows).toHaveLength(1);
  // A second export does not duplicate the text shadow.
  const twice = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer(back.document, await createFigmaExportTemplate()))))).vooFile;
  expect(twice.document.nodes[0].shadow).toMatchObject({ color: "#ff0000", blur: 4 });
  expect(twice.document.nodes[0].effects.shadows).toHaveLength(1);
});

it("keeps a stroke on an image layer", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 8, 8, 8]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const image = { hash, hashHex: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), bytes, name: "cover" };
  const nodes = [{ id: "n", name: "N", kind: "image", imageId: "cover", x: 0, y: 0, width: 50, height: 50, stroke: "#0000ff", strokeWidth: 3, strokeOpacity: 0.5 }];
  const assets = new Map([["cover", image]]);
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate(), { imageAssets: assets });
  expect(container.message.nodeChanges.at(-1).strokePaints).toHaveLength(1);
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "x", images: assets }))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ stroke: "#0000ff", strokeWidth: 3 });
  expect(back.document.nodes[0].strokeOpacity).toBeCloseTo(0.5, 5);
});

it("keeps a hidden stroke hidden through the save path", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ffffff",
    stroke: "#ff0000", strokeWidth: 2, strokeHidden: true }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  // The paint is written with its colour but not shown; Figma has no separate hidden flag.
  expect(container.message.nodeChanges.at(-1).strokePaints[0]).toMatchObject({ type: "SOLID", visible: false });
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ stroke: "#ff0000", strokeWidth: 2, strokeHidden: true });
});

it("keeps an image stroke through the save path", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const image = { hash, hashHex: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), bytes, name: "cover" };
  const assets = new Map([["cover", image]]);
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ffffff",
    stroke: "data:image/png;base64,iVBORw0KGgo=", strokeImageId: "cover", strokeWidth: 3,
    strokeImageScaleMode: "crop", strokeImageTransform: [0.5, 0, 0, 0.5, 0.25, 0.25] }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate(), { imageAssets: assets });
  expect(container.message.nodeChanges.at(-1).strokePaints[0]).toMatchObject({ type: "IMAGE", image: { hash: image.hash } });
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "x", images: assets }))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ strokeImageId: `img-${image.hashHex}`, strokeWidth: 3, strokeImageScaleMode: "crop" });
  expect(back.document.nodes[0].strokeImageTransform).toEqual([0.5, 0, 0, 0.5, 0.25, 0.25]);
});

it("collects an image stroke's asset for the save path", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 8, 8, 8]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const hashHex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  const dataUrl = "data:image/png;base64," + Buffer.from(bytes).toString("base64");
  const scene = { nodes: [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ffffff",
    stroke: dataUrl, strokeImageId: "cover", strokeWidth: 3 }] };
  // The stroke references the picture, so its id must be read like a fill's.
  const assets = await collectFigmaImageAssets(scene, async () => dataUrl);
  expect(assets.get("cover")).toMatchObject({ hashHex });
  const container = buildFigContainer(scene, await createFigmaExportTemplate(), { imageAssets: assets });
  expect(container.message.nodeChanges.at(-1).strokePaints[0]).toMatchObject({ type: "IMAGE", image: { hash } });
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "x", images: assets }))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ strokeImageId: `img-${hashHex}`, strokeWidth: 3 });
});

it("keeps stacked strokes with no primary width", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const image = { hash, hashHex: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), bytes, name: "cover" };
  const nodes = [{ id: "n", name: "N", kind: "image", imageId: "cover", x: 0, y: 0, width: 50, height: 50,
    strokes: [{ stroke: "#000000", strokeWidth: 2 }, { stroke: "#0000ff", strokeWidth: 2, strokeOpacity: 0.5, blendMode: "multiply" }] }];
  const assets = new Map([["cover", image]]);
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate(), { imageAssets: assets });
  const raw = container.message.nodeChanges.at(-1);
  expect(raw.strokeWeight).toBe(2);
  expect(raw.strokePaints).toHaveLength(2);
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "x", images: assets }))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ stroke: "#000000", strokeWidth: 2 });
  expect(back.document.nodes[0].strokes).toMatchObject([{ stroke: "#000000" }, { stroke: "#0000ff", strokeOpacity: 0.5, blendMode: "multiply" }]);
});

it("keeps stacked strokes on a Boolean result", async () => {
  const nodes = [{ id: "n", name: "N", kind: "boolean", operation: "union", x: 0, y: 0, width: 100, height: 100, fill: "#ff0000", strokeWidth: 2,
    strokes: [{ stroke: "#000000", strokeWidth: 2 }, { stroke: "#0000ff", strokeWidth: 2, strokeOpacity: 0.5 }],
    sources: [{ type: "rect", x: 0, y: 0, w: 60, h: 60 }, { type: "rect", x: 40, y: 40, w: 60, h: 60 }] }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0].kind).toBe("path");
  expect(back.document.nodes[0].strokes).toMatchObject([{ stroke: "#000000" }, { stroke: "#0000ff", strokeOpacity: 0.5 }]);
});

it("reports vertical text as a save loss", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 20, height: 100, text: "Hi", fontSize: 16, fill: "#000000", direction: "vertical" }];
  expect(figSaveLosses({ nodes })).toContainEqual({ key: "fig.save.lossVerticalText", params: { count: 1 } });
  // Horizontal text is unaffected.
  expect(figSaveLosses({ nodes: [{ ...nodes[0], direction: "horizontal" }] })).not.toContainEqual(expect.objectContaining({ key: "fig.save.lossVerticalText" }));
});

it("keeps an absolutely positioned auto-layout child", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 200,
      autoLayout: { direction: "horizontal", gap: 8, padding: 8, justifyContent: "start", alignItems: "start", widthMode: "fixed", heightMode: "fixed" } },
    { id: "c", name: "Child", kind: "rect", parentId: "f", x: 20, y: 20, width: 30, height: 30, fill: "#ff0000", layoutPosition: "absolute" },
  ];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  expect(container.message.nodeChanges.find((n) => n.name === "Child").stackPositioning).toBe("ABSOLUTE");
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes.find((n) => n.name === "Child").layoutPosition).toBe("absolute");
});

it("reports blend modes Figma cannot express", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#ff0000", blendMode: "divide" }];
  expect(figSaveLosses({ nodes })).toContainEqual({ key: "fig.save.lossBlendModes", params: { count: 1 } });
  expect(figSaveLosses({ nodes: [{ ...nodes[0], blendMode: "multiply" }] })).not.toContainEqual(expect.objectContaining({ key: "fig.save.lossBlendModes" }));
});

it("reports a baseline shift as a save loss", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000", baselineShift: 5 }];
  expect(figSaveLosses({ nodes })).toContainEqual({ key: "fig.save.lossBaselineShift", params: { count: 1 } });
  expect(figSaveLosses({ nodes: [{ ...nodes[0], baselineShift: 0 }] })).not.toContainEqual(expect.objectContaining({ key: "fig.save.lossBaselineShift" }));
});

it("keeps stacked strokes on text", async () => {
  const nodes = [{ id: "t", name: "T", kind: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontSize: 16, fill: "#000000",
    strokes: [{ stroke: "#000000", strokeWidth: 2 }, { stroke: "#0000ff", strokeWidth: 2, strokeOpacity: 0.5 }] }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ stroke: "#000000", strokeWidth: 2 });
  expect(back.document.nodes[0].strokes).toMatchObject([{ stroke: "#000000" }, { stroke: "#0000ff", strokeOpacity: 0.5 }]);
});

it("keeps a gradient's centre through export", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50,
    fill: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%) /* voo-gradient-center: 30% 40% */" }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(parseGradient(back.document.nodes[0].fill).geometry).toMatchObject({ centerX: 30, centerY: 40 });
});

it("reports stacked strokes with differing widths", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50, fill: "#ff0000",
    strokes: [{ stroke: "#000000", strokeWidth: 2 }, { stroke: "#0000ff", strokeWidth: 6 }] }];
  expect(figSaveLosses({ nodes })).toContainEqual({ key: "fig.save.lossStrokeWidths", params: { count: 1 } });
  expect(figSaveLosses({ nodes: [{ ...nodes[0], strokes: [{ stroke: "#000000", strokeWidth: 2 }, { stroke: "#0000ff", strokeWidth: 2 }] }] }))
    .not.toContainEqual(expect.objectContaining({ key: "fig.save.lossStrokeWidths" }));
});

it("records an image's original dimensions from its bytes", async () => {
  // Minimal PNG header: signature + IHDR length/type + 640x480.
  const png = new Uint8Array(33);
  png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  const view = new DataView(png.buffer);
  view.setUint32(8, 13, false);
  png.set([73, 72, 68, 82], 12); // IHDR
  view.setUint32(16, 640, false);
  view.setUint32(20, 480, false);
  png[24] = 8; png[25] = 2;
  const scene = { nodes: [{ id: "n", name: "N", kind: "image", imageId: "cover", x: 0, y: 0, width: 50, height: 50 }] };
  const assets = await collectFigmaImageAssets(scene, async () => "data:image/png;base64," + Buffer.from(png).toString("base64"));
  expect(assets.get("cover")).toMatchObject({ width: 640, height: 480 });
  const container = buildFigContainer(scene, await createFigmaExportTemplate(), { imageAssets: assets });
  const paint = container.message.nodeChanges.at(-1).fillPaints[0];
  expect(paint.originalImageWidth).toBe(640);
  expect(paint.originalImageHeight).toBe(480);
});

it("keeps a conic gradient's start angle", async () => {
  const nodes = [{ id: "n", name: "N", kind: "rect", x: 0, y: 0, width: 50, height: 50,
    fill: "conic-gradient(from 45deg at 50% 50%, #ff0000 0%, #0000ff 100%)" }];
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer({ nodes }, await createFigmaExportTemplate()))))).vooFile;
  expect(String(back.document.nodes[0].fill)).toContain("from 45deg");
});

it("warns when text font features cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    textData: { characters: "Hi" }, fontVariantOrdinal: true, fontVariantNumericSpacing: "TABULAR" })] }, new Map());
  expect(out.pages[0].nodes[0].text).toBe("Hi");
  expect(out.warnings.map((w) => w.message)).toContain("text-features-dropped");
  const plain = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    textData: { characters: "Hi" }, fontVariantCommonLigatures: true, fontVariantNumericSpacing: "NORMAL" })] }, new Map());
  expect(plain.warnings.map((w) => w.message)).not.toContain("text-features-dropped");
});

it("keeps an outline mask through maskIsOutline", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 200, height: 200 },
    { id: "m", name: "Mask", kind: "rect", parentId: "f", x: 0, y: 0, width: 50, height: 50, fill: "#000000", maskBase: true, maskType: "outline" },
    { id: "c", name: "Clipped", kind: "rect", parentId: "f", x: 10, y: 10, width: 20, height: 20, fill: "#ff0000", clipTo: "m" },
  ];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const rawMask = container.message.nodeChanges.find((n) => n.name === "Mask");
  expect(rawMask).toMatchObject({ mask: true, maskType: "OUTLINE", maskIsOutline: true });
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(back.document.nodes.find((n) => n.name === "Mask")).toMatchObject({ maskBase: true, maskType: "outline" });
  // A newer file may only set maskIsOutline.
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ name: "OutlineOnly", mask: true, maskIsOutline: true })] }, new Map());
  expect(out.pages[0].nodes[0]).toMatchObject({ maskBase: true, maskType: "outline" });
});

it("warns when a stroke cap size cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ strokeWeight: 2,
    strokePaints: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    strokeCapSize: { value: 150, units: "PERCENT" } })] }, new Map());
  expect(out.pages[0].nodes[0].strokeWidth).toBe(2);
  expect(out.warnings.map((w) => w.message)).toContain("stroke-cap-size-dropped");
});

it("keeps an image layer's fill opacity", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 3, 3, 3]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const image = { hash, hashHex: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), bytes, name: "cover" };
  const assets = new Map([["cover", image]]);
  const nodes = [{ id: "n", name: "N", kind: "image", imageId: "cover", x: 0, y: 0, width: 50, height: 50, fillOpacity: 0.5, blendMode: "multiply" }];
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate(), { imageAssets: assets });
  expect(container.message.nodeChanges.at(-1).fillPaints[0]).toMatchObject({ opacity: 0.5, blendMode: "MULTIPLY" });
  const back = (await figBytesToVooFileStreaming(await serializeFigArchive(container, { name: "x", images: assets }))).vooFile;
  expect(back.document.nodes[0]).toMatchObject({ fillOpacity: 0.5, fillBlendMode: "multiply" });
});

it("warns when a text align cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    textData: { characters: "Hi" }, textAlignHorizontal: "JUSTIFIED" })] }, new Map());
  expect(out.pages[0].nodes[0].align).toBe("left");
  expect(out.warnings.map((w) => w.message)).toContain("text-align-dropped");
  const kept = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    textData: { characters: "Hi" }, textAlignHorizontal: "CENTER" })] }, new Map());
  expect(kept.pages[0].nodes[0].align).toBe("center");
  expect(kept.warnings.map((w) => w.message)).not.toContain("text-align-dropped");
});

it("warns when a text decoration cannot be kept", () => {
  const out = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    textData: { characters: "Hi" }, textDecoration: "STRIKETHROUGH" })] }, new Map());
  expect(out.pages[0].nodes[0].underline).toBe(false);
  expect(out.warnings.map((w) => w.message)).toContain("text-decoration-dropped");
  const kept = figmaMessageToPages({ nodeChanges: [oldDoc(), oldCanvas(), oldNode({ type: "TEXT",
    textData: { characters: "Hi" }, textDecoration: "UNDERLINE" })] }, new Map());
  expect(kept.pages[0].nodes[0].underline).toBe(true);
  expect(kept.warnings.map((w) => w.message)).not.toContain("text-decoration-dropped");
});

it("writes a connected graph with no orphan nodes or unused blobs", async () => {
  const nodes = [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 300, height: 200 },
    { id: "empty", name: "Empty", kind: "group", parentId: "f", x: 0, y: 100, width: 0, height: 0 },
    { id: "mask", name: "Mask", kind: "rect", parentId: "f", x: 10, y: 10, width: 50, height: 50, fill: "#000000", maskBase: true },
    { id: "photo", name: "Photo", kind: "rect", parentId: "f", x: 10, y: 10, width: 50, height: 50, fill: "#00ff00", clipTo: "mask" },
    { id: "path", name: "Path", kind: "path", parentId: "f", x: 200, y: 0, width: 50, height: 50, fill: "#0000ff", points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 25, y: 50, close: true }] },
    { id: "loose", name: "LooseChild", kind: "rect", parentId: "missing-parent", x: 0, y: 0, width: 5, height: 5, fill: "#123456" },
  ];
  const changes = buildFigContainer({ nodes }, await createFigmaExportTemplate()).message.nodeChanges;
  const key = (guid) => `${guid.sessionID}:${guid.localID}`;
  const byKey = new Map(changes.map((n) => [key(n.guid), n]));
  expect(byKey.size).toBe(changes.length);
  expect(changes.filter((n) => n.parentIndex && !byKey.has(key(n.parentIndex.guid)))).toEqual([]);
  const seen = new Set();
  const walk = (n) => { if (seen.has(key(n.guid))) return; seen.add(key(n.guid));
    for (const other of changes) if (other.parentIndex && key(other.parentIndex.guid) === key(n.guid)) walk(other); };
  walk(changes[0]);
  expect(changes.filter((n) => !seen.has(key(n.guid)))).toEqual([]);
  expect(changes.filter((n) => n.mask === true).length).toBe(1);
  const container = buildFigContainer({ nodes }, await createFigmaExportTemplate());
  const referenced = new Set();
  for (const n of container.message.nodeChanges) {
    for (const g of n.fillGeometry ?? []) if (g.commandsBlob !== undefined) referenced.add(g.commandsBlob);
    if (n.vectorData?.vectorNetworkBlob !== undefined) referenced.add(n.vectorData.vectorNetworkBlob);
  }
  expect([...referenced].filter((i) => i >= container.message.blobs.length)).toEqual([]);
  expect(container.message.blobs.map((_, i) => i).filter((i) => !referenced.has(i))).toEqual([]);
});

it("keeps a frame background's paint opacity through the save path", async () => {
  const doc = { nodes: [
    { id: "f", name: "Frame", kind: "group", isFrame: true, x: 0, y: 0, width: 200, height: 120 },
    { id: "bg", parentId: "f", name: "Frame Background", kind: "rect", isFrameBackground: true, x: 0, y: 0, width: 200, height: 120,
      fill: "#3366cc", fillOpacity: 0.4, stroke: "#112233", strokeWidth: 2, strokeOpacity: 0.25 },
  ] };
  const container = buildFigContainer(doc, await createFigmaExportTemplate());
  const frame = container.message.nodeChanges.find((n) => n.name === "Frame");
  expect(frame.fillPaints?.[0]).toMatchObject({ opacity: 0.4 });
  expect(frame.strokePaints?.[0]).toMatchObject({ opacity: 0.25 });
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  const background = back.document.nodes.find((n) => n.isFrameBackground);
  expect(background.fillOpacity).toBeCloseTo(0.4, 5);
  expect(background.strokeOpacity).toBeCloseTo(0.25, 5);
});
