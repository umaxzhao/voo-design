import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parseFigFile } from "../../../src/canvas/figma/fig-file.js";
import { figmaMessageToPages } from "../../../src/canvas/figma/figma-to-voo.js";
import { figBytesToVooFileStreaming } from "../../../src/canvas/figma/figma-to-voo.js";
import { deserialiseDocument, serialiseDocument } from "../../../src/canvas/editor/scene_model_serialization.js";

const fixtureBytes = async () =>
  new Uint8Array(await readFile(new URL("../../fixtures/figma-images/image-mask-gradient.fig", import.meta.url)));

async function importFixture() {
  const { message, images } = await parseFigFile(await fixtureBytes());
  return figmaMessageToPages(message, images);
}

const byName = (nodes, name) => nodes.find((node) => node.name === name);

describe("native FIG images, image masks and gradients", () => {
  it("keeps every image fill as an image-backed layer with its asset", async () => {
    const result = await importFixture();
    const nodes = result.pages[0].nodes;
    const imageNodes = nodes.filter((node) => node.kind === "image");
    expect(imageNodes.map((node) => node.name)).toEqual([
      "Photo",
      "Overlay",
      "BallMask Background",
      "IconImage",
      "RotatedImage",
      "FilteredImage",
    ]);
    for (const node of imageNodes) expect(node.imageId).toMatch(/^img-/);
    // Ellipses keep their shape but still carry the native image paint.
    expect(byName(nodes, "Ball")).toMatchObject({ kind: "ellipse", imageScaleMode: "fill" });
    expect(byName(nodes, "Ball").imageId).toMatch(/^img-/);
    expect(Object.keys(result.assets)).toHaveLength(2);
  });

  it("uses a frame with an image fill as a mask for the layers above it", async () => {
    const nodes = (await importFixture()).pages[0].nodes;
    const mask = byName(nodes, "BallMask");
    expect(mask).toMatchObject({ kind: "group", maskBase: true });
    expect(byName(nodes, "Shade").clipTo).toBe(mask.id);
    // The mask's own subtree is not a second visible copy of the image.
    expect(byName(nodes, "BallMask Background").maskBase).toBeUndefined();
  });

  it("keeps the container mask link through save and reopen", async () => {
    const page = (await importFixture()).pages[0];
    const reopened = deserialiseDocument(serialiseDocument({ ...page, backgroundColor: "transparent" }));
    const mask = byName(reopened.nodes, "BallMask");
    expect(mask.maskBase).toBe(true);
    expect(byName(reopened.nodes, "Shade").clipTo).toBe(mask.id);
  });

  it("maps image strokes, region image fills, paint rotation and filters", async () => {
    const nodes = (await importFixture()).pages[0].nodes;
    const stroke = byName(nodes, "StrokeImage");
    expect(stroke.strokeWidth).toBe(8);
    expect(stroke.stroke).toMatch(/^data:image\/png;base64,/);
    expect(stroke.strokeImageId).toMatch(/^img-/);

    const regionIcon = byName(nodes, "RegionIcon");
    const regions = nodes.filter((node) => node.parentId === regionIcon.id);
    expect(regions).toHaveLength(2);
    expect(regions[0].fill).toBe("#ff0000");
    expect(regions[1].imageId).toMatch(/^img-/);

    expect(byName(nodes, "RotatedImage")).toMatchObject({ imageRotation: 90, imageScaleMode: "fill" });
    expect(byName(nodes, "FilteredImage").adjustments.exposure).toMatchObject({ enabled: true, value: 1 });
  });

  it("maps a radial gradient's native scale into the editor geometry", async () => {
    const nodes = (await importFixture()).pages[0].nodes;
    const mask = byName(nodes, "RadialMask");
    // transform m00/m11 = 0.5: the gradient radius is a quarter of the box.
    expect(mask.fill).toContain("radial-gradient(ellipse 25% 25% at 50% 50%");
    expect(byName(nodes, "RadialContent").clipTo).toBe(mask.id);
  });

  it("keeps a gradient overlay above an image as a second paint", async () => {
    const nodes = (await importFixture()).pages[0].nodes;
    const overlay = byName(nodes, "Overlay");
    expect(overlay.fills).toHaveLength(2);
    expect(overlay.fills[0].imageId).toBe(overlay.imageId);
    expect(overlay.fills[1].fill).toContain("linear-gradient");
  });

  it("expands a nested instance whose leaves are images", async () => {
    const nodes = (await importFixture()).pages[0].nodes;
    const instance = byName(nodes, "Badge");
    expect(instance).toBeDefined();
    const icon = byName(nodes, "IconImage");
    expect(icon).toBeDefined();
    expect(icon.imageId).toMatch(/^img-/);
    expect(nodes.some((node) => node.name === "IconInstance")).toBe(true);
  });

  it("streams the fixture with every image asset handed to the host", async () => {
    const assets = [];
    const result = await figBytesToVooFileStreaming(await fixtureBytes(), {
      onAsset: ({ assetId, buffer }) => assets.push({ assetId, bytes: buffer.byteLength }),
    });
    expect(assets).toHaveLength(2);
    expect(assets[0].assetId).toMatch(/^img-/);
    expect(assets[0].bytes).toBeGreaterThan(0);
    expect(result.layerCount).toBeGreaterThan(0);
    expect(result.vooFile.assets).toEqual({});
  });
});
