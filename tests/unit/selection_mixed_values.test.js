import { describe, expect, it } from "vitest";
import { commonValue, nodesToPatch, MIXED } from "../../src/canvas/editor/selection_values.js";

const nodes = [
  { id: "a", opacity: 1, cornerRadius: 0 },
  { id: "b", opacity: 0.5, cornerRadius: 4 },
  { id: "c", opacity: 1, cornerRadius: 8 },
];

describe("mixed property values", () => {
  it("reports MIXED only when the selection disagrees", () => {
    expect(commonValue(nodes, "opacity")).toBe(MIXED);
    expect(commonValue([nodes[0], nodes[2]], "opacity")).toBe(1);
    expect(commonValue([], "opacity")).toBe(MIXED);
  });

  it("patches only the layers that differ", () => {
    expect(nodesToPatch(nodes, "opacity", 1)).toEqual(["b"]);
    expect(nodesToPatch(nodes, "cornerRadius", 0)).toEqual(["b", "c"]);
  });

  it("clearing a property targets the layers that still have it", () => {
    expect(nodesToPatch(nodes, "cornerRadius", undefined)).toEqual(["a", "b", "c"]);
    expect(nodesToPatch([{ id: "x" }], "cornerRadius", undefined)).toEqual([]);
  });
});
