import { expect, it, vi } from "vitest";
import { collectFigmaImageAssets, figmaImageIds } from "../../../src/canvas/figma/figma-image-assets.js";
import { buildFigContainer } from "../../../src/canvas/figma/voo-to-fig.js";
import { createFigmaExportTemplate } from "../../../src/canvas/figma/figma-schema.js";
import { parseFigFile, serializeFigArchive } from "../../../src/canvas/figma/fig-file.js";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

it("writes one archive entry per distinct picture and keeps every reference", async () => {
  const scene = { nodes: [
    { id: "a", name: "A", kind: "image", imageId: "img-a", x: 0, y: 0, width: 10, height: 10 },
    { id: "b", name: "B", kind: "image", imageId: "img-a", x: 20, y: 0, width: 10, height: 10 },
    { id: "c", name: "C", kind: "image", imageId: "img-b", x: 40, y: 0, width: 10, height: 10 },
  ] };
  expect([...figmaImageIds(scene)]).toEqual(["img-a", "img-b"]);
  const assets = await collectFigmaImageAssets(scene, async () => PNG);
  const container = buildFigContainer(scene, await createFigmaExportTemplate(), { imageAssets: assets });
  const parsed = await parseFigFile(await serializeFigArchive(container, { name: "x", images: assets }));
  expect(parsed.images.size).toBe(1);
  const [hashHex] = [...parsed.images.keys()];
  const referenced = container.message.nodeChanges.flatMap((node) => (node.fillPaints ?? []).map((paint) => paint.image?.hash)).filter(Boolean);
  expect(referenced).toHaveLength(3);
  for (const hash of referenced) expect(Buffer.from(hash).toString("hex")).toBe(hashHex);
});

it("keeps image bytes unchanged and keys them by their content hash", async () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";
  const svg = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><text>é</text></svg>');
  const sources = { png, svg };
  const scene = { nodes: [
    { id: "a", name: "A", kind: "image", imageId: "png", x: 0, y: 0, width: 10, height: 10 },
    { id: "b", name: "B", kind: "image", imageId: "svg", x: 20, y: 0, width: 10, height: 10 },
  ] };
  const assets = await collectFigmaImageAssets(scene, async (id) => sources[id]);
  const container = buildFigContainer(scene, await createFigmaExportTemplate(), { imageAssets: assets });
  const parsed = await parseFigFile(await serializeFigArchive(container, { name: "x", images: assets }));
  const expected = {
    png: Buffer.from(png.split(",")[1], "base64"),
    svg: Buffer.from(decodeURIComponent(svg.split(",")[1]), "utf8"),
  };
  expect(parsed.images.size).toBe(2);
  for (const [id, bytes] of Object.entries(expected)) {
    const hashHex = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
    expect(Buffer.from(parsed.images.get(hashHex) ?? [])).toEqual(bytes);
    expect(Buffer.from(assets.get(id).hash).toString("hex")).toBe(hashHex);
  }
});

it("skips an unreadable asset unless asked to throw", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const read = async () => { throw new Error("asset-unavailable"); };
  expect((await collectFigmaImageAssets({ nodes: [{ imageId: "gone" }] }, read)).size).toBe(0);
  await expect(collectFigmaImageAssets({ nodes: [{ imageId: "gone" }] }, read, { onMissing: "throw" })).rejects.toThrow("asset-unavailable");
  warn.mockRestore();
});
