import { describe, expect, it } from "vitest";
import { updateNodes } from "../../src/canvas/editor/doc_ops_nodes.js";

describe("updateNodes with several patches for one layer", () => {
  it("merges them instead of keeping only the last patch", () => {
    const doc = { nodes: [{ id: "r1", kind: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#E5484D" }] };
    const next = updateNodes(doc, [
      { id: "r1", x: 140, y: 60 },
      { id: "r1", fill: "#2F6FED" },
    ]);
    expect(next.nodes[0]).toMatchObject({ x: 140, y: 60, fill: "#2F6FED" });
  });

  it("keeps the last value when the same field is patched twice", () => {
    const doc = { nodes: [{ id: "r1", kind: "rect", x: 0, fill: "#E5484D" }] };
    const next = updateNodes(doc, [
      { id: "r1", fill: "#111111" },
      { id: "r1", fill: "#2F6FED" },
    ]);
    expect(next.nodes[0].fill).toBe("#2F6FED");
  });

  it("still applies patches to different layers", () => {
    const doc = { nodes: [{ id: "a", x: 0 }, { id: "b", x: 0 }] };
    const next = updateNodes(doc, [
      { id: "a", x: 10 },
      { id: "b", x: 20 },
    ]);
    expect(next.nodes.map((node) => node.x)).toEqual([10, 20]);
  });

  it("keeps both fields across 25 alternating batch orders", () => {
    for (let i = 0; i < 25; i += 1) {
      const patches = i % 2
        ? [{ id: "r1", x: 140, y: 60 }, { id: "r1", fill: "#2F6FED" }]
        : [{ id: "r1", fill: "#2F6FED" }, { id: "r1", x: 140, y: 60 }];
      const next = updateNodes({ nodes: [{ id: "r1", x: 0, y: 0, fill: "#E5484D" }] }, patches);
      expect(next.nodes[0]).toMatchObject({ x: 140, y: 60, fill: "#2F6FED" });
    }
  });
});
