// A document can carry a legacy/broken parent cycle (a parented to b, b to a).
// Every other hierarchy walk in the panel guards against it (isInsideGroup,
// buildInactiveCanvasRows, moveAffectedIds), but groupArtworkIds recursed
// through children without a visited set, so selecting or ranging over such a
// folder blew the stack. The walk must terminate and still return every
// artwork unit exactly once.
import { describe, expect, it } from "vitest";
import { groupArtworkIds } from "../../src/canvas/editor/layer_selection.js";

const group = (id, parentId = null) => ({ id, kind: "group", parentId });
const leaf = (id, parentId = null) => ({ id, kind: "rect", parentId });

describe("groupArtworkIds survives cyclic parent links", () => {
  it("terminates on a two-group cycle and keeps the leaf units", () => {
    const objects = [
      group("a", "b"),
      group("b", "a"),
      leaf("c", "a"),
      leaf("d", "b"),
    ];
    let ids;
    expect(() => {
      ids = groupArtworkIds(objects, "a");
    }).not.toThrow();
    expect([...ids].sort()).toEqual(["c", "d"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("terminates when a group is its own parent", () => {
    const objects = [group("self", "self"), leaf("inside", "self")];
    expect(() => groupArtworkIds(objects, "self")).not.toThrow();
    expect(groupArtworkIds(objects, "self")).toEqual(["inside"]);
  });

  it("keeps the ordinary nested result unchanged", () => {
    const objects = [
      group("outer"),
      group("inner", "outer"),
      leaf("one", "inner"),
      leaf("two", "outer"),
    ];
    expect(groupArtworkIds(objects, "outer")).toEqual(["one", "two"]);
  });
});
