// Line-mode end to end: threshold and detail must change the traced output of
// a real fixture, not just round-trip through the tool arguments.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { traceBitmapToCenterlines } from "../../src/canvas/agent/image_centerline_trace.js";

function readPgm(relativePath) {
  const buffer = readFileSync(new URL(relativePath, import.meta.url));
  let position = 0;
  const token = () => {
    while (position < buffer.length && /\s/.test(String.fromCharCode(buffer[position]))) position += 1;
    let value = "";
    while (position < buffer.length && !/\s/.test(String.fromCharCode(buffer[position]))) {
      value += String.fromCharCode(buffer[position]);
      position += 1;
    }
    return value;
  };
  assert.equal(token(), "P5");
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

const bitmap = readPgm("../fixtures/centerline/text.pgm");
const base = traceBitmapToCenterlines(bitmap, { threshold: 192, detail: 6 });
const thresholdChanged = traceBitmapToCenterlines(bitmap, { threshold: 96, detail: 6 });
const detailChanged = traceBitmapToCenterlines(bitmap, { threshold: 192, detail: 2 });

const geometry = (result) => result.paths.map((path) => `${path.d}|${path.strokeWidth}`).join(";");
assert.ok(base.paths.length > 0, "the fixture must trace to at least one stroke");
assert.notEqual(geometry(thresholdChanged), geometry(base), "threshold must alter the traced output");
assert.notEqual(geometry(detailChanged), geometry(base), "detail must alter the traced output");
console.log("centerline line-mode e2e passed", {
  basePaths: base.paths.length,
  thresholdPaths: thresholdChanged.paths.length,
  detailPaths: detailChanged.paths.length,
});
