import { describe, expect, it } from "vitest";

import {
  classifyVectorizeSource,
  vectorizeModeHintKey,
} from "../../src/canvas/editor/vectorize_source_classify.js";

function bitmap(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(pixel(x, y), (y * width + x) * 4);
  }
  return { data, width, height };
}

describe("vectorize source heuristic", () => {
  it("classifies a many-colour gradient as a photo", () => {
    const result = classifyVectorizeSource(bitmap(64, 64, (x, y) => [x * 4, y * 4, 128, 255]));
    expect(result).toMatchObject({ kind: "photo" });
    expect(result.colourCount).toBeGreaterThan(64);
  });

  it("classifies crisp two-tone line art as line art", () => {
    const result = classifyVectorizeSource(
      bitmap(64, 64, (x, y) => (x % 16 < 2 || y % 16 < 2 ? [0, 0, 0, 255] : [255, 255, 255, 255])),
    );
    expect(result).toMatchObject({ kind: "line-art" });
    expect(result.colourCount).toBe(2);
    expect(result.edgeDensity).toBeGreaterThan(0.1);
  });

  it("returns null for a malformed sample", () => {
    expect(classifyVectorizeSource(null)).toBeNull();
    expect(classifyVectorizeSource({ data: new Uint8ClampedArray(3), width: 1, height: 1 })).toBeNull();
  });

  it("maps mode/source pairs to the non-blocking hint", () => {
    expect(vectorizeModeHintKey("line", "photo")).toBe("editor.vectorize.hintUseFill");
    expect(vectorizeModeHintKey("fill", "line-art")).toBe("editor.vectorize.hintUseLine");
    expect(vectorizeModeHintKey("line", "line-art")).toBeNull();
    expect(vectorizeModeHintKey("fill", "photo")).toBeNull();
  });
});
