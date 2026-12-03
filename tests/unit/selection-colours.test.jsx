import { describe, expect, it } from "vitest";
import { replaceSelectionColour, selectionColours } from "../../src/canvas/components/editor_properties/selection_colors_section.jsx";
import { formatDiamondGradient } from "../../src/canvas/color_picker/diamond_gradient.js";
import { formatMeshGradient } from "../../src/canvas/color_picker/mesh_gradient.js";

const LINEAR = "linear-gradient(90deg, #FFFFFF 0%, #A3E635 100%)";

describe("page and selection paint collection", () => {
  it("keeps complete gradients and counts each matching layer once", () => {
    const colours = selectionColours([
      { id: "a", fill: LINEAR, stroke: LINEAR },
      { id: "b", fills: [{ fill: LINEAR }, { fill: "#ffffff" }] },
    ]);
    expect(colours).toEqual([
      { colour: LINEAR, gradient: true, nodes: ["a", "b"] },
      { colour: "#FFFFFF", gradient: false, nodes: ["b"] },
    ]);
  });

  it("includes visible secondary fills and strokes but excludes hidden paints and images", () => {
    const colours = selectionColours([
      {
        id: "a",
        fill: "#FF0000",
        fills: [
          { fill: "#FF0000", visible: false },
          { fill: LINEAR },
          { fill: 'url("photo.png")' },
        ],
        strokeFills: [{ fill: "#ffffff" }, { fill: "#000000" }],
      },
    ]);
    expect(colours.map((entry) => entry.colour)).toEqual([
      LINEAR,
      "#FFFFFF",
      "#000000",
    ]);
  });

  it("recolours visible paints without changing a hidden matching paint or its mirror", () => {
    const node = {
      id: "card", fill: "#112233", fillHidden: true, stroke: "#AABBCC", strokeHidden: true,
      fills: [{ fill: "#112233", visible: false }, { fill: "#112233", opacity: 0.3 }],
      strokes: [{ stroke: "#def8", strokeWidth: 3 }, { stroke: "#112233", strokeWidth: 2, visible: false }],
    };
    const colours = selectionColours([node, { id: "empty", fills: [], fill: "#FF0000" }]);
    expect(colours.map(({ colour }) => colour)).toEqual(["#112233", "#DDEEFF88"]);
    const updates = [];
    const engine = {
      getDocument: () => ({ nodes: [node] }),
      updateNode: (_id, patch) => updates.push(patch),
      commit: () => {},
    };
    replaceSelectionColour(engine, ["card"], "#112233", "#010203");
    expect(updates[0]).toEqual({ fills: [node.fills[0], { fill: "#010203", opacity: 0.3 }] });
    replaceSelectionColour(engine, ["card"], "#DDEEFF88", "#012345");
    expect(updates[1]).toEqual({ strokes: [{ stroke: "#01234588", strokeWidth: 3 }, node.strokes[1]] });
  });

  it("does not merge gradients with different directions or stops", () => {
    expect(
      selectionColours([
        { id: "a", fill: LINEAR },
        { id: "b", fill: LINEAR.replace("90deg", "180deg") },
        { id: "c", fill: LINEAR.replace("#A3E635", "#000000") },
      ]),
    ).toHaveLength(3);
  });

  it.each([
    "radial-gradient(circle, #FFFFFF, #000000)",
    "conic-gradient(from 45deg, #FFFFFF, #000000)",
    formatDiamondGradient("45deg"),
    formatMeshGradient(),
  ])("preserves supported gradient previews: %#", (gradient) => {
    expect(selectionColours([{ id: "a", fill: gradient }])).toEqual([
      { colour: gradient, gradient: true, nodes: ["a"] },
    ]);
  });
});
