import { describe, expect, it } from "vitest";
import {
  SELECTION_CONTEXT_LIMITS,
  buildSelectionContext,
} from "../../src/canvas/agent/selection_context.js";

const documentNodes = [
  {
    id: "frame-home",
    name: "Home",
    kind: "frame",
    isFrame: true,
    x: 0,
    y: 0,
    width: 1440,
    height: 900,
    fill: "#ffffff",
  },
  {
    id: "hero",
    name: "Hero",
    kind: "rect",
    parentId: "frame-home",
    x: 0,
    y: 0,
    width: 1440,
    height: 420,
    fill: "#111827",
    cornerRadius: 16,
  },
  {
    id: "title",
    name: "Title",
    kind: "text",
    parentId: "hero",
    x: 64,
    y: 72,
    width: 520,
    height: 56,
    text: "Build faster",
    fill: "#ffffff",
    fontSize: 48,
    fontWeight: 700,
  },
  {
    id: "cta",
    name: "CTA",
    kind: "rect",
    parentId: "frame-home",
    x: 64,
    y: 760,
    width: 180,
    height: 48,
    fills: [{ fill: "#22c55e" }],
    strokes: [{ fill: "#000000", strokeWidth: 2 }],
    cornerRadius: 24,
  },
  {
    id: "frame-mobile",
    name: "Mobile",
    kind: "frame",
    isFrame: true,
    x: 1500,
    y: 0,
    width: 393,
    height: 852,
    fill: "#ffffff",
  },
  {
    id: "card",
    name: "Card",
    kind: "group",
    parentId: "frame-mobile",
    x: 16,
    y: 16,
    width: 361,
    height: 200,
  },
  {
    id: "label",
    name: "Label",
    kind: "text",
    parentId: "card",
    x: 24,
    y: 24,
    width: 200,
    height: 24,
    text: "Hello",
    fill: "#111111",
  },
];

const selection = () => ({
  nodes: [documentNodes[0], documentNodes[4]],
  documentNodes,
  images: [
    { name: "Home", dataUrl: "data:image/png;base64,AAA" },
    { name: "Mobile", dataUrl: "data:image/png;base64,BBB" },
  ],
});

describe("buildSelectionContext", () => {
  it("keeps rendered references and a brief frame summary for raster output", () => {
    const result = buildSelectionContext(selection(), "raster");
    expect(result.truncated).toBe(false);
    expect(result.images.map((image) => image.name)).toEqual(["Home", "Mobile"]);
    const structure = JSON.parse(result.structure);
    expect(structure.target).toBe("raster");
    expect(structure.selection).toEqual([
      { name: "Home", kind: "frame", x: 0, y: 0, w: 1440, h: 900 },
      { name: "Mobile", kind: "frame", x: 1500, y: 0, w: 393, h: 852 },
    ]);
    // Raster context is deliberately shallow: no descendant tree.
    expect(structure.selection[0]).not.toHaveProperty("children");
  });

  it("sends the selected object tree instead of images for code output", () => {
    const raster = buildSelectionContext(selection(), "raster");
    const code = buildSelectionContext(selection(), "code");
    expect(code.images).toBeUndefined();
    expect(code.structure).not.toBe(raster.structure);
    expect(code.truncated).toBe(false);

    const structure = JSON.parse(code.structure);
    expect(structure.target).toBe("code");
    const home = structure.selection[0];
    expect(home).toMatchObject({
      id: "frame-home",
      name: "Home",
      kind: "frame",
      x: 0,
      y: 0,
      w: 1440,
      h: 900,
      style: { fill: "#ffffff" },
    });
    const hero = home.children[0];
    expect(hero).toMatchObject({
      id: "hero",
      kind: "rect",
      x: 0,
      y: 0,
      w: 1440,
      h: 420,
      style: { fill: "#111827", cornerRadius: 16 },
    });
    const title = hero.children[0];
    expect(title).toMatchObject({
      id: "title",
      kind: "text",
      text: "Build faster",
      x: 64,
      y: 72,
      w: 520,
      h: 56,
      style: { fill: "#ffffff", fontSize: 48, fontWeight: 700 },
    });
    // The second selected Frame keeps its own branch and group hierarchy.
    const mobile = structure.selection[1];
    expect(mobile.children[0]).toMatchObject({ id: "card", kind: "group" });
    expect(mobile.children[0].children[0]).toMatchObject({
      id: "label",
      text: "Hello",
    });
    // Paint stacks and paint objects collapse to the same style fields.
    expect(home.children[1]).toMatchObject({
      id: "cta",
      style: { fill: "#22c55e", stroke: "#000000", strokeWidth: 2, cornerRadius: 24 },
    });
  });

  it("caps the node count, samples breadth-first and says what was omitted", () => {
    const result = buildSelectionContext(selection(), "code", { maxNodes: 3 });
    expect(result.truncated).toBe(true);
    const structure = JSON.parse(result.structure);
    expect(structure.meta).toMatchObject({
      nodeCount: 3,
      nodeLimit: 3,
      truncated: true,
      sampled: true,
    });
    expect(structure.meta.omitted).toBe(4);
    expect(structure.meta.notice).toBe("已截断 4 个节点");
    // The first levels survive: both Frames and Home's first child.
    expect(structure.selection.map((entry) => entry.id)).toEqual([
      "frame-home",
      "frame-mobile",
    ]);
    expect(structure.selection[0].children[0].id).toBe("hero");
  });

  it("keeps the serialized structure under the character budget", () => {
    const full = buildSelectionContext(selection(), "code");
    const maxChars = Math.floor(full.structure.length / 2);
    const result = buildSelectionContext(selection(), "code", { maxChars });
    expect(result.structure.length).toBeLessThanOrEqual(maxChars);
    expect(result.truncated).toBe(true);
    expect(JSON.parse(result.structure).meta.notice).toMatch(/^已截断 \d+ 个节点$/);
  });

  it("stops at the depth limit and counts the hidden descendants", () => {
    const result = buildSelectionContext(
      { nodes: [documentNodes[0]], documentNodes },
      "code",
      { maxDepth: 1 },
    );
    expect(result.truncated).toBe(true);
    const structure = JSON.parse(result.structure);
    const home = structure.selection[0];
    expect(home.children.map((entry) => entry.id)).toEqual(["hero", "cta"]);
    expect(home.children[0]).not.toHaveProperty("children");
    expect(structure.meta.omitted).toBe(1);
    expect(structure.meta.notice).toBe("已截断 1 个节点");
  });

  it("bounds raster images separately from the text budget", () => {
    const result = buildSelectionContext(selection(), "raster", { maxImages: 1 });
    expect(result.images).toHaveLength(1);
    expect(result.truncated).toBe(true);

    const budgeted = buildSelectionContext(selection(), "raster", {
      maxImages: 6,
      maxImageChars: 10,
    });
    expect(budgeted.images).toHaveLength(0);
    expect(budgeted.truncated).toBe(true);
  });

  it("truncates the raster summary when the frame list exceeds the budget", () => {
    const frames = Array.from({ length: 20 }, (_, index) => ({
      id: `frame-${index}`,
      name: `Frame ${index}`,
      kind: "frame",
      isFrame: true,
      x: index * 100,
      y: 0,
      width: 100,
      height: 100,
    }));
    const result = buildSelectionContext({ nodes: frames }, "raster", {
      maxChars: 300,
    });
    expect(result.structure.length).toBeLessThanOrEqual(300);
    expect(result.truncated).toBe(true);
    expect(JSON.parse(result.structure).meta.notice).toMatch(/^已截断 \d+ 个节点$/);
  });

  it("survives empty selections and unknown targets", () => {
    expect(() => buildSelectionContext(null, "code")).not.toThrow();
    expect(buildSelectionContext(null, "code")).toEqual({ truncated: false });
    expect(buildSelectionContext([], "raster")).toEqual({
      images: [],
      truncated: false,
    });
    expect(
      buildSelectionContext({ nodes: [], documentNodes: [], images: [] }, "code"),
    ).toEqual({ truncated: false });
    // Unknown targets fall back to the existing raster behaviour.
    expect(buildSelectionContext(selection(), "video").images).toHaveLength(2);
  });

  it("guards against parent cycles and accepts nested children without a document", () => {
    const cyclic = [
      { id: "a", name: "A", kind: "group", parentId: "b" },
      { id: "b", name: "B", kind: "group", parentId: "a" },
      { id: "c", name: "C", kind: "rect", parentId: "a", width: 10, height: 10 },
    ];
    const result = buildSelectionContext(
      { nodes: [cyclic[0]], documentNodes: cyclic },
      "code",
      { maxDepth: 50 },
    );
    const structure = JSON.parse(result.structure);
    expect(structure.selection[0].children.map((entry) => entry.id)).toEqual([
      "b",
      "c",
    ]);

    const nested = [
      {
        id: "root",
        name: "Root",
        kind: "frame",
        isFrame: true,
        width: 100,
        height: 100,
        children: [
          {
            id: "child",
            name: "Child",
            kind: "text",
            text: "Hi",
            x: 1,
            y: 2,
            width: 3,
            height: 4,
          },
        ],
      },
    ];
    const nestedStructure = JSON.parse(
      buildSelectionContext(nested, "code").structure,
    );
    expect(nestedStructure.selection[0].children[0]).toMatchObject({
      id: "child",
      text: "Hi",
      x: 1,
      y: 2,
      w: 3,
      h: 4,
    });
  });

  it("exposes the documented defaults", () => {
    expect(SELECTION_CONTEXT_LIMITS.maxChars).toBe(60_000);
    expect(SELECTION_CONTEXT_LIMITS.maxDepth).toBeGreaterThan(0);
  });
});

describe("buildSelectionContext sampling priority", () => {
  it("keeps text layers ahead of earlier non-text siblings when sampling", () => {
    const nodes = [
      {
        id: "frame",
        name: "Frame",
        kind: "frame",
        isFrame: true,
        width: 800,
        height: 600,
      },
    ];
    for (let index = 0; index < 500; index += 1) {
      nodes.push({
        id: `rect-${index}`,
        name: `Rect ${index}`,
        kind: "rect",
        parentId: "frame",
        x: index,
        y: 0,
        width: 10,
        height: 10,
        fill: "#eeeeee",
      });
    }
    nodes.push({
      id: "deep-text",
      name: "Headline",
      kind: "text",
      parentId: "frame",
      x: 0,
      y: 10,
      width: 300,
      height: 40,
      text: "Important copy",
      fill: "#000000",
    });

    const result = buildSelectionContext(
      { nodes: [nodes[0]], documentNodes: nodes },
      "code",
      { maxNodes: 20 },
    );
    const flat = [];
    const walk = (list) =>
      (list ?? []).forEach((entry) => {
        flat.push(entry.id);
        walk(entry.children);
      });
    walk(JSON.parse(result.structure).selection);
    // BFS would have filled the budget with 19 earlier rects and dropped this.
    expect(flat).toContain("deep-text");
    expect(flat).not.toContain("rect-19");
    expect(flat[0]).toBe("frame");
  });

  it("lands on the exact maximal JSON at the character boundary", () => {
    const first = buildSelectionContext(selection(), "code", { maxChars: 700 });
    const size = first.structure.length;
    expect(size).toBeLessThanOrEqual(700);
    expect(first.truncated).toBe(true);

    const at = buildSelectionContext(selection(), "code", { maxChars: size });
    expect(at.structure.length).toBe(size);
    const below = buildSelectionContext(selection(), "code", {
      maxChars: size - 1,
    });
    expect(below.structure.length).toBeLessThan(size);
    expect(JSON.parse(below.structure).meta.nodeCount).toBeLessThan(
      JSON.parse(at.structure).meta.nodeCount,
    );
  });

  it("holds the 60KB budget on 200 frames and thousands of nodes", () => {
    const nodes = [];
    for (let frameIndex = 0; frameIndex < 200; frameIndex += 1) {
      const frame = {
        id: `frame-${frameIndex}`,
        name: `Frame ${frameIndex}`,
        kind: "frame",
        isFrame: true,
        x: frameIndex * 1600,
        y: 0,
        width: 1440,
        height: 900,
        fill: "#ffffff",
      };
      nodes.push(frame);
      const group = {
        id: `group-${frameIndex}`,
        name: `Group ${frameIndex}`,
        kind: "group",
        parentId: frame.id,
        x: 0,
        y: 0,
        width: 1440,
        height: 900,
      };
      nodes.push(group);
      for (let rectIndex = 0; rectIndex < 12; rectIndex += 1) {
        nodes.push({
          id: `rect-${frameIndex}-${rectIndex}`,
          name: `Rect ${frameIndex}-${rectIndex}`,
          kind: "rect",
          parentId: group.id,
          x: rectIndex * 20,
          y: rectIndex * 10,
          width: 100,
          height: 40,
          fill: "#e5e7eb",
        });
      }
      nodes.push({
        id: `text-${frameIndex}`,
        name: `Text ${frameIndex}`,
        kind: "text",
        parentId: group.id,
        x: 20,
        y: 20,
        width: 400,
        height: 40,
        text: `Caption ${frameIndex}`,
        fill: "#111111",
        fontSize: 18,
      });
    }
    const large = {
      nodes: nodes.filter((entry) => entry.isFrame),
      documentNodes: nodes,
    };

    const capped = buildSelectionContext(large, "code");
    const cappedStructure = JSON.parse(capped.structure);
    expect(nodes.length).toBeGreaterThan(2000);
    expect(capped.structure.length).toBeLessThanOrEqual(60_000);
    expect(capped.truncated).toBe(true);
    expect(cappedStructure.meta.notice).toMatch(/^已截断 \d+ 个节点$/);
    expect(cappedStructure.meta.nodeCount).toBeLessThanOrEqual(
      SELECTION_CONTEXT_LIMITS.maxNodes,
    );

    // Raise the node cap so the 60KB character budget is the binding limit.
    const result = buildSelectionContext(large, "code", { maxNodes: 5000 });
    const structure = JSON.parse(result.structure);
    expect(result.structure.length).toBeLessThanOrEqual(60_000);
    expect(result.structure.length).toBeGreaterThan(59_000);
    expect(result.truncated).toBe(true);
    expect(structure.meta.nodeCount).toBeGreaterThan(
      cappedStructure.meta.nodeCount,
    );

    const flat = [];
    const walk = (list) =>
      (list ?? []).forEach((entry) => {
        flat.push(entry.id);
        walk(entry.children);
      });
    walk(structure.selection);
    // BFS keeps the 200 frames and their groups, so no text; priority keeps it.
    expect(flat).toContain("text-99");
    expect(flat).not.toContain("rect-0-0");

    // The exact boundary: the same document at the produced size keeps the
    // same payload, one character less drops at least one node.
    const size = result.structure.length;
    const at = buildSelectionContext(large, "code", {
      maxNodes: 5000,
      maxChars: size,
    });
    expect(at.structure.length).toBe(size);
    const below = buildSelectionContext(large, "code", {
      maxNodes: 5000,
      maxChars: size - 1,
    });
    expect(below.structure.length).toBeLessThan(size);
    expect(JSON.parse(below.structure).meta.nodeCount).toBeLessThan(
      structure.meta.nodeCount,
    );
  });
});
