import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

/** Reads one of the 8-bit binary PGM centreline fixtures as RGBA. */
function readPgm(name) {
  const buffer = readFileSync(
    fileURLToPath(new URL(`../fixtures/centerline/${name}.pgm`, import.meta.url)),
  );
  const text = buffer.toString("latin1", 0, 64);
  const header = text.match(/^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/);
  const width = Number(header[1]);
  const height = Number(header[2]);
  const max = Number(header[3]);
  const offset = header[0].length;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const value = Math.round((buffer[offset + index] * 255) / max);
    data.set([value, value, value, 255], index * 4);
  }
  return { data, width, height };
}

describe("vectorize source classification", () => {
  it("reads the real line-art fixtures as line art", () => {
    for (const name of ["text", "icon", "lineart"]) {
      const result = classifyVectorizeSource(readPgm(name));
      expect(result, name).toMatchObject({ kind: "line-art" });
      expect(result.photoScore, name).toBeLessThan(0.5);
    }
  });

  it("classifies a many-colour gradient as a photo", () => {
    const result = classifyVectorizeSource(
      bitmap(64, 64, (x, y) => [x * 4, y * 4, (x + y) * 2, 255]),
    );
    expect(result).toMatchObject({ kind: "photo" });
    expect(result.colourCount).toBeGreaterThan(64);
    expect(result.photoScore).toBeGreaterThanOrEqual(0.5);
  });

  it("classifies a crisp two-tone drawing as line art", () => {
    const result = classifyVectorizeSource(
      bitmap(64, 64, (x, y) =>
        x % 16 < 2 || y % 16 < 2 ? [0, 0, 0, 255] : [255, 255, 255, 255],
      ),
    );
    expect(result).toMatchObject({ kind: "line-art" });
    expect(result.colourCount).toBe(2);
    expect(result.edgeDensity).toBeGreaterThan(0.05);
  });

  it("keeps a soft grayscale photo out of line art", () => {
    const result = classifyVectorizeSource(
      bitmap(64, 64, (x, y) => {
        const shade = (x * 3 + y * 5) % 256;
        return [shade, shade, shade, 255];
      }),
    );
    expect(result).toMatchObject({ kind: "photo" });
    expect(result.chroma).toBe(0);
  });

  it("ignores transparent pixels and rejects empty or malformed samples", () => {
    expect(classifyVectorizeSource(null)).toBeNull();
    expect(
      classifyVectorizeSource({ data: new Uint8ClampedArray(3), width: 1, height: 1 }),
    ).toBeNull();
    expect(
      classifyVectorizeSource({
        data: new Uint8ClampedArray(4),
        width: 1,
        height: 1,
      }),
    ).toBeNull();
    expect(
      classifyVectorizeSource({
        data: new Uint8ClampedArray([0, 0, 0, 0]),
        width: 1,
        height: 1,
      }),
    ).toBeNull();
  });

  it("maps disagreeing mode/source pairs to one hint and agreeing pairs to none", () => {
    expect(vectorizeModeHintKey("line", "photo")).toBe("editor.vectorize.hintUseFill");
    expect(vectorizeModeHintKey("fill", "line-art")).toBe("editor.vectorize.hintUseLine");
    expect(vectorizeModeHintKey("line", "line-art")).toBeNull();
    expect(vectorizeModeHintKey("fill", "photo")).toBeNull();
    expect(vectorizeModeHintKey("line", null)).toBeNull();
    expect(vectorizeModeHintKey("fill", null)).toBeNull();
  });
});
