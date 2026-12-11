import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { LINE_TRACE_DEFAULTS, MAX_SOURCE_PIXELS, assertSourceSize, coverageStrokeWidth, traceBitmapToCenterlines } from "../../src/canvas/agent/image_centerline_trace.js";
import { traceBitmapToPaths } from "../../src/canvas/agent/image_trace.js";

/* --------------------------------------------------------------- fixtures */

const TRANSPARENT = [0, 0, 0, 0];
const BLACK = [0, 0, 0, 255];
const WHITE = [255, 255, 255, 255];

function createBitmap(width, height, fill = TRANSPARENT) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set(fill, i * 4);
  return { data, width, height };
}

function paintRect(bitmap, x0, y0, x1, y1, rgba) {
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) bitmap.data.set(rgba, (y * bitmap.width + x) * 4);
  }
}

/** Reads the 8-bit binary PGM fixtures used for the text/icon/line-art cases. */
function readPgm(name) {
  const buffer = readFileSync(fileURLToPath(new URL(`../fixtures/centerline/${name}.pgm`, import.meta.url)));
  let position = 0;
  const token = () => {
    for (;;) {
      while (position < buffer.length && /\s/.test(String.fromCharCode(buffer[position]))) position += 1;
      if (buffer[position] !== 0x23) break; // '#'
      while (position < buffer.length && buffer[position] !== 0x0a) position += 1;
    }
    let value = "";
    while (position < buffer.length && !/\s/.test(String.fromCharCode(buffer[position]))) {
      value += String.fromCharCode(buffer[position]);
      position += 1;
    }
    return value;
  };
  expect(token()).toBe("P5");
  const width = Number(token());
  const height = Number(token());
  token(); // max value
  position += 1; // single whitespace after the header
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const value = buffer[position + i];
    data.set([value, value, value, 255], i * 4);
  }
  return { data, width, height };
}

function verticesOf(d) {
  return (d.match(/[ML]/g) ?? []).length;
}

function coordinatesOf(d) {
  return (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

function expectAbsolutePath(d) {
  expect(d.startsWith("M")).toBe(true);
  expect(d.replace(/[MLZ0-9,.-]/g, "")).toBe("");
}

/* -------------------------------------------------------------- input rules */

describe("traceBitmapToCenterlines input contract", () => {
  it("rejects a pixel buffer whose length does not match width*height*4", () => {
    expect(() => traceBitmapToCenterlines({ data: new Uint8ClampedArray(12), width: 2, height: 2 })).toThrow(/length/);
  });

  it("rejects missing pixel data", () => {
    expect(() => traceBitmapToCenterlines({ width: 2, height: 2 })).toThrow(/data/);
    expect(() => traceBitmapToCenterlines({ data: null, width: 2, height: 2 })).toThrow(/data/);
  });

  it("guards oversized sources with a clear message", () => {
    expect(() => assertSourceSize(4096, 4096)).not.toThrow();
    expect(() => assertSourceSize(8192, 8192)).toThrow(/8192x8192 is too large/);
    let thrown;
    try {
      assertSourceSize(8192, 8192);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({
      name: "RangeError",
      code: "VECTORIZE_IMAGE_TOO_LARGE",
      width: 8192,
      height: 8192,
      limit: MAX_SOURCE_PIXELS,
    });
    expect(() => assertSourceSize(8192, 8192, 64 * 1024 * 1024)).not.toThrow();
    expect(MAX_SOURCE_PIXELS).toBe(32 * 1024 * 1024);
    expect(() =>
      traceBitmapToCenterlines({ data: { length: 8192 * 8192 * 4 }, width: 8192, height: 8192 }),
    ).toThrow(/8192x8192 is too large/);
  });

  it("rejects negative or non-finite dimensions", () => {
    expect(() => traceBitmapToCenterlines({ data: new Uint8ClampedArray(0), width: -1, height: 1 })).toThrow(/width/);
    expect(() => traceBitmapToCenterlines({ data: new Uint8ClampedArray(0), width: 1, height: Infinity })).toThrow(/height/);
  });
});

/* ------------------------------------------------------------- line basics */

describe("traceBitmapToCenterlines", () => {
  it("pins the tuned line-mode defaults", () => {
    expect(LINE_TRACE_DEFAULTS).toEqual({ threshold: 192, detail: 6 });
  });

  it("keeps the straight-line output identical at the default settings", () => {
    const bitmap = createBitmap(40, 25);
    paintRect(bitmap, 5, 10, 26, 13, BLACK);
    const result = traceBitmapToCenterlines(bitmap);
    expect(result.paths).toHaveLength(1);
    expect(result.paths[0].d).toBe("M6.5,11.5L23.5,11.5");
  });

  it("collapses a thick bar to one open stroke along its middle", () => {
    const bitmap = createBitmap(40, 25);
    paintRect(bitmap, 5, 10, 26, 13, BLACK);
    const result = traceBitmapToCenterlines(bitmap, { detail: 8 });
    expect(result.paths).toHaveLength(1);
    const [path] = result.paths;
    expect(path.closed).toBe(false);
    expectAbsolutePath(path.d);
    expect(path.d).toMatch(/^M6\.5,11\.5L23\.5,11\.5$/);
  });

  it("returns a closed stroke for the outline of a thick rectangle", () => {
    const bitmap = createBitmap(40, 25, WHITE);
    paintRect(bitmap, 8, 5, 30, 7, BLACK);
    paintRect(bitmap, 8, 19, 30, 21, BLACK);
    paintRect(bitmap, 8, 5, 10, 21, BLACK);
    paintRect(bitmap, 28, 5, 30, 21, BLACK);
    const result = traceBitmapToCenterlines(bitmap, { detail: 5 });
    expect(result.paths).toHaveLength(1);
    expect(result.paths[0].closed).toBe(true);
    expect(result.paths[0].d.endsWith("Z")).toBe(true);
    expectAbsolutePath(result.paths[0].d);
    // Junction merging restores the geometric corner instead of cutting it
    // diagonally: a right angle stays a right angle.
    expect(result.paths[0].d).toBe("M8.5,18.5L8.5,5.5L28.5,5.5L28.5,19.5L9.5,19.5Z");
  });

  it("bridges a 15px gap between collinear stroke halves", () => {
    const bitmap = createBitmap(300, 60);
    paintRect(bitmap, 20, 28, 120, 32, BLACK);
    paintRect(bitmap, 135, 28, 260, 32, BLACK);
    const result = traceBitmapToCenterlines(bitmap, { detail: 5 });
    expect(result.paths).toHaveLength(1);
    expect(result.paths[0].d).toMatch(/^M22\.5,29\.5L257\.5,29\.5$/);
  });

  it("closes near-continuous loops on real fixtures", () => {
    for (const name of ["icon", "lineart"]) {
      const result = traceBitmapToCenterlines(readPgm(name), { detail: 5 });
      expect(result.paths.some((path) => path.closed)).toBe(true);
    }
  });

  it("keeps every coordinate inside the bitmap", () => {
    const bitmap = readPgm("lineart");
    const result = traceBitmapToCenterlines(bitmap, { detail: 5 });
    expect(result.paths.length).toBeGreaterThan(0);
    for (const path of result.paths) {
      expectAbsolutePath(path.d);
      const numbers = coordinatesOf(path.d);
      for (let i = 0; i + 1 < numbers.length; i += 2) {
        expect(numbers[i]).toBeGreaterThanOrEqual(0);
        expect(numbers[i]).toBeLessThanOrEqual(bitmap.width);
        expect(numbers[i + 1]).toBeGreaterThanOrEqual(0);
        expect(numbers[i + 1]).toBeLessThanOrEqual(bitmap.height);
      }
    }
  });

  it("uses the threshold for dark ink on an opaque background", () => {
    const bitmap = createBitmap(32, 16, [220, 220, 220, 255]);
    paintRect(bitmap, 4, 4, 24, 8, [150, 150, 150, 255]);
    expect(traceBitmapToCenterlines(bitmap, { threshold: 100 }).paths).toHaveLength(0);
    expect(traceBitmapToCenterlines(bitmap, { threshold: 200 }).paths.length).toBeGreaterThan(0);
  });

  it("treats opaque pixels as ink on a transparent source", () => {
    const bitmap = createBitmap(32, 16);
    paintRect(bitmap, 4, 4, 24, 8, WHITE);
    expect(traceBitmapToCenterlines(bitmap, { threshold: 0 }).paths.length).toBeGreaterThan(0);
  });

  it("estimates a wider stroke for thicker ink", () => {
    const thick = createBitmap(40, 25);
    paintRect(thick, 5, 8, 30, 18, BLACK);
    const thin = createBitmap(40, 25);
    paintRect(thin, 5, 11, 30, 13, BLACK);
    const thickWidth = traceBitmapToCenterlines(thick).paths[0].strokeWidth;
    const thinWidth = traceBitmapToCenterlines(thin).paths[0].strokeWidth;
    expect(thickWidth).toBeGreaterThan(thinWidth);
    expect(thickWidth).toBeGreaterThanOrEqual(8);
    expect(thinWidth).toBeLessThanOrEqual(2);
  });

  it("splits a thin stem from a thick body into different widths", () => {
    const bitmap = createBitmap(80, 60);
    paintRect(bitmap, 10, 25, 70, 45, BLACK);
    paintRect(bitmap, 38, 5, 42, 30, BLACK);
    const widths = traceBitmapToCenterlines(bitmap).paths.map((path) => path.strokeWidth);
    expect(widths.some((width) => width <= 4)).toBe(true);
    expect(widths.some((width) => width >= 10)).toBe(true);
  });

  it("derives the coverage stroke width from the median residual depth", () => {
    expect(coverageStrokeWidth([1, 1, 1], 1)).toBe(2);
    expect(coverageStrokeWidth([1, 2, 3], 1)).toBe(4);
    expect(coverageStrokeWidth([1, 1, 2], 2)).toBe(4);
    expect(coverageStrokeWidth([], 1)).toBe(1);
  });

  it("adds bounded coverage strokes for thick multi-stroke artwork", () => {
    const result = traceBitmapToCenterlines(readPgm("text"), { detail: 5 });
    const coverage = result.paths.filter((path) => path.coverage);
    expect(coverage.length).toBeGreaterThan(0);
    expect(coverage.length).toBeLessThanOrEqual(8);
    expect(coverage.every((path) => path.closed && path.strokeWidth >= 2)).toBe(true);
  });

  it("adds no coverage strokes to a single straight line", () => {
    const bitmap = createBitmap(40, 25);
    paintRect(bitmap, 5, 10, 26, 13, BLACK);
    const result = traceBitmapToCenterlines(bitmap, { detail: 8 });
    expect(result.paths).toHaveLength(1);
    expect(result.paths.some((path) => path.coverage)).toBe(false);
  });

  it("varies the width estimate across text strokes", () => {
    const result = traceBitmapToCenterlines(readPgm("text"), { detail: 5 });
    const widths = result.paths.map((path) => path.strokeWidth);
    expect(widths.every((width) => typeof width === "number" && width >= 1)).toBe(true);
    expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths) * 1.2);
  });

  it("keeps more vertices at higher detail", () => {
    const bitmap = readPgm("text");
    const coarse = traceBitmapToCenterlines(bitmap, { detail: 2 });
    const fine = traceBitmapToCenterlines(bitmap, { detail: 9 });
    const count = (result) => result.paths.reduce((sum, path) => sum + verticesOf(path.d), 0);
    expect(count(fine)).toBeGreaterThanOrEqual(count(coarse));
  });
});

/* ------------------------------------------------------- fixture comparison */

describe("centerline vs outline on real fixtures", () => {
  for (const name of ["text", "icon", "lineart"]) {
    it(`produces fewer editable vertices than the fill trace for ${name}`, () => {
      const bitmap = readPgm(name);
      const fill = traceBitmapToPaths(bitmap, { maxColors: 6, minArea: 12 });
      const line = traceBitmapToCenterlines(bitmap, { detail: 5 });
      const fillVertices = fill.layers.reduce(
        (sum, layer) => sum + layer.paths.reduce((count, path) => count + verticesOf(path.d), 0),
        0,
      );
      const lineVertices = line.paths.reduce((sum, path) => sum + verticesOf(path.d), 0);
      expect(line.paths.length).toBeGreaterThan(0);
      expect(lineVertices).toBeGreaterThan(0);
      expect(lineVertices).toBeLessThan(fillVertices);
    });
  }
});
