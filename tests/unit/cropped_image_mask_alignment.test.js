import { describe, expect, it, vi } from "vitest";
import { shouldEmbedCroppedMask } from "../../src/canvas/editor/editor_mask_lifecycle.js";
import {
  createCroppedLayerCanvas,
  imageCropCanvasTransform,
} from "../../src/canvas/editor/image_layer_crop.js";

describe("Cropped image mask alignment", () => {
  it("embeds a rounded-integer matte back into source space when node.crop has fractional dimensions", () => {
    const crop = { x: 213.4, y: 87.2, width: 345.6, height: 286.8 };
    const node = { id: "img-1", kind: "image", width: 188, height: 156, crop };
    // exportNodePng rounds crop.width / crop.height to integers (346 x 287).
    const matte = { width: 346, height: 287 };

    expect(shouldEmbedCroppedMask(matte, 1024, 1024, crop, node)).toBe(true);
  });

  it("embeds a display-sized matte when a cropped image was exported at node dimensions", () => {
    const crop = { x: 100.25, y: 50.75, width: 400.5, height: 300.25 };
    const node = { id: "img-2", kind: "image", width: 188, height: 156, crop };
    const matte = { width: 188, height: 156 };

    expect(shouldEmbedCroppedMask(matte, 1024, 1024, crop, node)).toBe(true);
  });

  it("embeds any matte when explicitly marked as cropped by the matting pipeline", () => {
    const crop = { x: 100.25, y: 50.75, width: 400.5, height: 300.25 };
    const node = { id: "img-3", kind: "image", width: 188, height: 156, crop };
    const matte = { width: 512, height: 384 };

    expect(
      shouldEmbedCroppedMask(matte, 1024, 1024, crop, node, { cropped: true }),
    ).toBe(true);
  });

  it("does not re-embed a full-source matte when cropped flag is not set", () => {
    const crop = { x: 100, y: 50, width: 400, height: 300 };
    const node = { id: "img-4", kind: "image", width: 188, height: 156, crop };
    const fullMatte = { width: 1024, height: 1024 };

    expect(shouldEmbedCroppedMask(fullMatte, 1024, 1024, crop, node)).toBe(false);
  });

  it("does not embed when the crop covers the entire source image", () => {
    const crop = { x: 0, y: 0, width: 1024, height: 1024 };
    const node = { id: "img-5", kind: "image", width: 188, height: 156, crop };
    const matte = { width: 1024, height: 1024 };

    expect(
      shouldEmbedCroppedMask(matte, 1024, 1024, crop, node, { cropped: true }),
    ).toBe(false);
  });

  it("extracts only the cropped sub-region in createCroppedLayerCanvas for pixel tools", () => {
    const drawImage = vi.fn();
    const fakeCanvas = { width: 0, height: 0, getContext: () => ({ drawImage }) };
    const origDocument = globalThis.document;
    globalThis.document = { createElement: () => fakeCanvas };
    try {
      const bitmap = { naturalWidth: 1000, naturalHeight: 800 };
      const node = {
        id: "img-crop",
        kind: "image",
        width: 200,
        height: 160,
        crop: { x: 100.5, y: 50.25, width: 399.6, height: 299.4 },
      };
      const result = createCroppedLayerCanvas(bitmap, node);
      expect(result.isCropped).toBe(true);
      expect(result.width).toBe(400);
      expect(result.height).toBe(299);
      expect(drawImage).toHaveBeenCalledWith(
        bitmap,
        100.5,
        50.25,
        399.6,
        299.4,
        0,
        0,
        400,
        299,
      );
    } finally {
      globalThis.document = origDocument;
    }
  });

  it("maps brush and mask strokes into the cropped source window via imageCropCanvasTransform", () => {
    const node = {
      id: "img-brush",
      kind: "image",
      width: 200,
      height: 150,
      crop: { x: 200, y: 100, width: 400, height: 300 },
    };
    const mapping = imageCropCanvasTransform(node, 1000, 800);
    // Center of displayed node (100, 75) must land on center of crop window (400, 250)
    expect(mapping.scaleX).toBe(2);
    expect(mapping.scaleY).toBe(2);
    expect(mapping.toCanvas({ x: 0, y: 0 })).toEqual({ x: 200, y: 100 });
    expect(mapping.toCanvas({ x: 100, y: 75 })).toEqual({ x: 400, y: 250 });
    expect(mapping.toCanvas({ x: 200, y: 150 })).toEqual({ x: 600, y: 400 });
  });
});
