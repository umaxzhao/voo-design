import { describe, expect, it } from "vitest";
import { changedRootRun, rootRunDocumentSupported, rootRuns, sameRootRunViewport } from "../../src/canvas/editor/root-run-preview.js";

const frame = (id, extra = {}) => ({ id, kind: "group", isFrame: true, opacity: 1, ...extra });
const rect = (id, parentId = null, extra = {}) => ({ id, kind: "rect", parentId, opacity: 1, ...extra });

function fixture() {
  return [frame("a"), rect("a-1", "a"), frame("b"), rect("b-1", "b"), rect("b-2", "b"), rect("c")];
}

describe("root-run preview boundaries", () => {
  it("finds contiguous top-level subtrees and rejects malformed ancestry", () => {
    const nodes = fixture();
    expect(rootRuns(nodes)).toEqual([
      { start: 0, end: 2, rootId: "a" },
      { start: 2, end: 5, rootId: "b" },
      { start: 5, end: 6, rootId: "c" },
    ]);
    expect(rootRuns([rect("orphan", "missing")])).toBeNull();
    expect(rootRuns([frame("a"), rect("child", "a"), rect("other", "missing")])).toBeNull();
  });

  it("accepts multiple immutable changes inside one root run", () => {
    const nodes = fixture();
    const next = nodes.map(node => ["b", "b-1", "b-2"].includes(node.id) ? { ...node, x: node.x + 10 } : node);
    expect(changedRootRun(nodes, next)).toEqual({ start: 2, end: 5, rootId: "b" });
  });

  it("rejects multi-root edits, insertion, deletion and reordering", () => {
    const nodes = fixture();
    expect(changedRootRun(nodes, nodes.map(node => ["a-1", "b-1"].includes(node.id) ? { ...node } : node))).toBeNull();
    expect(changedRootRun(nodes, [...nodes, rect("new")])).toBeNull();
    expect(changedRootRun(nodes, nodes.slice(1))).toBeNull();
    expect(changedRootRun(nodes, [nodes[2], nodes[3], nodes[4], nodes[0], nodes[1], nodes[5]])).toBeNull();
    expect(changedRootRun(nodes, nodes.map(node => ["a", "a-1"].includes(node.id) ? { ...node } : node))).toEqual({ start: 0, end: 2, rootId: "a" });
  });

  it("allows nested frames, images and ordinary shadows but rejects backdrop dependencies", () => {
    const nodes = fixture();
    expect(rootRunDocumentSupported([
      frame("a"), { ...rect("image", "a", { kind: "image", src: "data:image/png;base64,AA==" }), effects: { shadow: { enabled: true } } }, rect("b"),
    ])).toBe(true);
    for (const patch of [
      { clipTo: "other" }, { maskBase: true }, { maskId: "mask" }, { layerBlur: 4 }, { backgroundBlur: 4 },
      { kind: "adjustment" }, { kind: "boolean" }, { kind: "video" }, { blendMode: "multiply" },
      { fillBlendMode: "multiply" }, { effects: { glass: { enabled: true } } }, { animations: [{}] },
    ]) {
      const next = [...nodes];
      next[3] = { ...next[3], ...patch };
      expect(rootRunDocumentSupported(next)).toBe(false);
    }
  });

  it("compares viewport values instead of object identity", () => {
    const viewport = { zoom: 1.25, panX: 10, panY: 20 };
    expect(sameRootRunViewport(viewport, { ...viewport })).toBe(true);
    expect(sameRootRunViewport(viewport, { ...viewport, panX: 11 })).toBe(false);
  });
});
