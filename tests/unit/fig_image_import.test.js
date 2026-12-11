import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { figBytesToVooFileStreaming } from "../../src/canvas/figma/figma-streaming-import.js";

const fixture = (name) => new URL(`../fixtures/roundtrip/${name}`, import.meta.url);

describe("FIG image assets", () => {
  it("keeps embedded bitmaps as assets referenced by image nodes", async () => {
    const bytes = new Uint8Array(await readFile(fixture("image-1.fig")));
    const { vooFile, layerCount } = await figBytesToVooFileStreaming(bytes);
    expect(layerCount).toBeGreaterThan(0);
    const imageNode = vooFile.document.nodes.find((node) => node.kind === "image");
    expect(imageNode).toBeTruthy();
    expect(typeof imageNode.imageId).toBe("string");
    // Assets are base64-encoded (optionally as a data URL) in the voo JSON.
    const asset = vooFile.assets[imageNode.imageId];
    expect(typeof asset).toBe("string");
    const decoded = Buffer.from(asset.replace(/^data:[^,]+,/, ""), "base64");
    // The embedded bytes are the PNG written by generate-fig-image.mjs.
    expect(Array.from(decoded.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(imageNode.width).toBeGreaterThan(0);
    expect(imageNode.height).toBeGreaterThan(0);
  });
});
