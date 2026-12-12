import assert from "node:assert/strict";

import { compareIssueSets, lintIssues, nearbyNodes, overlapPairs, overflowIssues, textMetrics } from "../lib/issues.js";
import { compareCropToCanvas, decodePng, diffImages, encodePng, mapPixelsToNodes, pixelAt } from "../lib/pixels.js";

const doc = {
  width: 390,
  height: 844,
  nodes: [
    { id: "screen", kind: "frame", parentId: null, x: 0, y: 0, width: 390, height: 844, fill: "#ffffff", visible: true },
    { id: "card", kind: "frame", parentId: "screen", x: 24, y: 160, width: 342, height: 196, fill: "#f4faf6", visible: true },
    { id: "hero", kind: "rect", parentId: "card", x: 40, y: 176, width: 310, height: 104, fill: "#2f7d5b", visible: true },
    { id: "badge", kind: "frame", parentId: "card", x: 300, y: 168, width: 64, height: 24, fill: "#ff7a45", visible: true },
    { id: "price", kind: "text", parentId: "card", x: 336, y: 292, width: 45, height: 22, fill: "#0f3d2e", text: "¥128", fontSize: 18, visible: true },
    { id: "subtitle", kind: "text", parentId: "screen", x: 24, y: 128, width: 140, height: 36, boxWidth: 140, text: "手作青瓷 · 温润日常", fontSize: 14, visible: true },
  ],
};

const solid = (width, height, rgba) => {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set(rgba, i * 4);
  return { width, height, data };
};

export default {
  name: "geometry, lint and pixel evidence",
  async run() {
    const overflow = overflowIssues(doc);
    assert.equal(overflow.length, 1);
    assert.deepEqual(overflow[0].nodeIds, ["price", "card"]);
    assert.equal(overflow[0].edges.right, 15);

    const unexpected = overlapPairs(doc);
    assert.ok(unexpected.some(pair => pair.classification === "unexpected" && [pair.a, pair.b].includes("badge")));
    const intentional = overlapPairs(doc, { intentionalOverlaps: [{ a: "badge", b: "hero", reason: "有意的角标" }] });
    assert.ok(intentional.some(pair => pair.classification === "intentional" && pair.declaredReason === "有意的角标"));

    const lint = lintIssues(doc);
    assert.ok(Array.isArray(lint.issues));
    assert.ok(lint.score >= 0 && lint.score <= 100);
    const comparison = compareIssueSets(lint.issues, overflow);
    assert.ok(Array.isArray(comparison.geometricOnly));

    const nearby = nearbyNodes(doc, "price", { radius: 120 });
    assert.ok(nearby.some(entry => entry.id === "card" && entry.relationship === "ancestor"));
    assert.ok(nearby.some(entry => entry.id === "hero"));

    const texts = textMetrics(doc);
    assert.equal(texts.find(text => text.id === "subtitle").wrapped, true);
    assert.equal(texts.find(text => text.id === "price").overflowsParent, true);

    // A 4x4 canvas: red 2x2 block at (1,1), green elsewhere.
    const canvas = solid(4, 4, [0, 128, 0, 255]);
    for (let y = 1; y <= 2; y += 1) for (let x = 1; x <= 2; x += 1) {
      canvas.data.set([255, 0, 0, 255], (y * 4 + x) * 4);
    }
    const crop = solid(2, 2, [255, 0, 0, 255]);
    const roundTrip = decodePng(encodePng(canvas));
    assert.deepEqual(pixelAt(roundTrip, 1, 1), [255, 0, 0, 255]);
    const comparisonPixels = compareCropToCanvas(crop, canvas, { x: 1, y: 1, width: 2, height: 2 });
    assert.equal(comparisonPixels.ok, true);
    assert.equal(comparisonPixels.matchRatio, 1);

    const pixelDoc = { nodes: [
      { id: "red", kind: "rect", x: 0, y: 0, width: 2, height: 2, fill: "#ff0000", visible: true },
      { id: "green", kind: "rect", x: 0, y: 2, width: 4, height: 2, fill: "#008000", visible: true },
    ] };
    const mapping = mapPixelsToNodes({ doc: pixelDoc, canvas, minArea: 1, crops: new Map([["red", { image: crop, box: { x: 1, y: 1, width: 2, height: 2 } }]]) });
    assert.equal(mapping.entries.find(entry => entry.nodeId === "red").cropDelta, 0);

    const after = solid(4, 4, [0, 128, 0, 255]);
    const afterChanged = solid(4, 4, [0, 128, 0, 255]);
    afterChanged.data.set([0, 0, 255, 255], (3 * 4 + 3) * 4);
    const diff = diffImages(after, afterChanged, { x: 0, y: 0, width: 2, height: 2 });
    assert.equal(diff.ok, false);
    assert.equal(diff.changedInside, 0);
    assert.equal(diff.changedOutside, 1);
  },
};
