import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { createDocument, createGroupNode, createRectNode, createTextNode } from "../../src/canvas/editor/scene_model.js";
import { createPenNode } from "../../src/canvas/editor/scene_model_paths.js";
import { documentToScene, documentsToScene, requiresCanvas2dMediaFallback } from "../../src/canvas/editor/skia_scene_adapter.js";
import { buildSpatialIndex } from "../../src/canvas/editor/viewport_culling.js";

const checksum = (elements) => createHash("sha1").update(JSON.stringify(elements)).digest("hex");

/** The scene the pre-slot path produced: full visible-id filter, then the general walk. */
function legacyScene(doc, visibleRect, index) {
  const visibleIds = new Set(index.search(visibleRect).map((hit) => hit.id));
  const nodes = doc.nodes.filter((node) => visibleIds.has(node.id));
  return documentToScene({ ...doc, nodes }, { visibleRect, resolveImageUrl: () => null });
}

function expectSameScene(doc, visibleRect, index) {
  const actual = documentsToScene([doc], {
    spatialIndex: index,
    visibleRect,
    resolveImageUrl: () => null,
  });
  const expected = legacyScene(doc, visibleRect, index);
  expect(actual.length).toBe(expected.length);
  expect(checksum(actual)).toBe(checksum(expected));
  expect(actual).toEqual(expected);
  return actual;
}

function syntheticDoc() {
  const path = createPenNode([{ x: 0, y: 0, out: [8, 12] }, { x: 30, y: 0 }], "#335577", 2);
  const group = createGroupNode({ x: 80, y: 20, width: 220, height: 80 });
  const hiddenGroup = createGroupNode({ x: 560, y: 20, width: 220, height: 80 });
  hiddenGroup.visible = false;
  const text = createTextNode({ x: 120, y: 36, text: "child", fill: "#111111", fontSize: 14 });
  const hiddenText = createTextNode({ x: 600, y: 36, text: "hidden", fill: "#111111", fontSize: 14 });
  const lastText = createTextNode({ x: 760, y: 36, text: "last", fill: "#111111", fontSize: 14 });
  const rounded = createRectNode({ x: 300, y: 10, width: 64, height: 48, cornerRadius: 9, fill: "#dd8844" });
  const doc = createDocument(1000, 200, "#ffffff", { canvasId: "mixed-order" });
  doc.nodes = [
    { ...path, id: "path-a", x: 0, y: 0 },
    { ...group, id: "group-1" },
    { ...text, id: "text-child", parentId: "group-1", width: 90, height: 18 },
    { ...rounded, id: "rounded-a" },
    { ...path, id: "path-b", x: 430, y: 0 },
    { ...hiddenGroup, id: "group-hidden" },
    { ...hiddenText, id: "text-hidden", parentId: "group-hidden", width: 90, height: 18 },
    { ...lastText, id: "text-last", width: 90, height: 18 },
  ];
  return doc;
}

it("keeps paint order and output identical on a mixed synthetic page", () => {
  const doc = syntheticDoc();
  const index = buildSpatialIndex(doc.nodes);
  const all = expectSameScene(doc, { minX: -100, minY: -100, maxX: 1200, maxY: 400 }, index);
  expect(all.map(({ id }) => id)).toEqual([
    "frame-page", "path-a", "text-child", "rounded-a", "path-b", "text-last",
  ]);
  const partial = expectSameScene(doc, { minX: 250, minY: -10, maxX: 900, maxY: 120 }, index);
  expect(partial.map(({ id }) => id)).toEqual(["frame-page", "rounded-a", "path-b", "text-last"]);
});

it("matches the full-scan scene on a repository fixture document", () => {
  const bytes = gunzipSync(readFileSync(new URL("../fixtures/old-format/double11-original.voo.gz", import.meta.url)));
  const original = JSON.parse(new TextDecoder().decode(bytes)).document;
  // Two legacy rect nodes need the Canvas2D renderer; the rest is vector-safe.
  const unsupported = new Set(original.nodes
    .filter((node) => requiresCanvas2dMediaFallback({ nodes: [node] }))
    .map((node) => node.id));
  const doc = { ...original, nodes: original.nodes.filter((node) => !unsupported.has(node.id)) };
  expect(requiresCanvas2dMediaFallback(doc)).toBe(false);
  const index = buildSpatialIndex(doc.nodes);
  const box = index.data;
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  const all = expectSameScene(doc, { minX: box.minX - 10, minY: box.minY - 10, maxX: box.maxX + 10, maxY: box.maxY + 10 }, index);
  expect(all.length).toBeGreaterThan(200);
  const partial = expectSameScene(doc, {
    minX: box.minX + width * 0.2,
    minY: box.minY + height * 0.2,
    maxX: box.minX + width * 0.8,
    maxY: box.minY + height * 0.8,
  }, index);
  expect(partial.length).toBeGreaterThan(1);
  expect(partial.length).toBeLessThan(all.length);
});

it("falls back to document order when index slots are stale", () => {
  const doc = syntheticDoc();
  const nodes = doc.nodes;
  const index = buildSpatialIndex(nodes);
  [nodes[0], nodes[4]] = [nodes[4], nodes[0]];
  const visibleRect = { minX: 250, minY: -10, maxX: 900, maxY: 120 };
  const actual = expectSameScene(doc, visibleRect, index);
  expect(actual.map(({ id }) => id)).toEqual(["frame-page", "path-b", "rounded-a", "text-last"]);
});
