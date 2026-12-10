import { describe, expect, it } from "vitest";
import { describeNode, NODE_KIND } from "../../src/canvas/editor/scene_model.js";
import { sortFileList } from "../../src/canvas/components/welcome_dashboard/welcome_helpers.js";

const labels = {
  rect: "Rect", ellipse: "Ellipse", image: "Image", text: "Text",
  brush: "Brush", group: "Group", frame: "Frame", layer: "Layer",
};

describe("default layer names", () => {
  it("numbers unnamed shapes by row so duplicates are distinguishable", () => {
    const rect = { id: "r", kind: NODE_KIND.RECT };
    expect(describeNode(rect, 0, labels)).toBe("Rect 1");
    expect(describeNode(rect, 1, labels)).toBe("Rect 2");
    expect(describeNode({ ...rect, kind: NODE_KIND.ELLIPSE }, 0, labels)).toBe("Ellipse 1");
    expect(describeNode({ ...rect, kind: NODE_KIND.IMAGE }, 1, labels)).toBe("Image 2");
  });

  it("keeps an explicit name and ignores the row number", () => {
    expect(describeNode({ id: "r", kind: NODE_KIND.RECT, name: "Hero" }, 7, labels)).toBe("Hero");
  });
});

describe("sorting after a rename", () => {
  it("re-sorts a name-ordered list when an item is renamed", () => {
    const files = [{ name: "Beta" }, { name: "Alpha" }, { name: "Zulu" }];
    sortFileList(files, "name", "asc");
    expect(files.map((f) => f.name)).toEqual(["Alpha", "Beta", "Zulu"]);
    files[2].name = "Aardvark";
    sortFileList(files, "name", "asc");
    expect(files.map((f) => f.name)).toEqual(["Aardvark", "Alpha", "Beta"]);
  });
});
