import { describe, expect, it, vi } from "vitest";
import { documentToScene } from "../../src/canvas/editor/skia_scene_adapter.js";
import { drawNode } from "../../src/canvas/editor/render_node_dispatch.js";

describe("Empty Frame background fill rendering", () => {
  it.each([
    { label: "isFrame group", node: { id: "f1", kind: "group", isFrame: true, visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#ff3366", fillOpacity: 1 } },
    { label: "frame flag group", node: { id: "f2", kind: "group", frame: true, visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#33aa88", fillOpacity: 1 } },
    { label: "containerType frame group", node: { id: "f3", kind: "group", containerType: "frame", visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#3366ff", fillOpacity: 1 } },
    { label: "kind frame node", node: { id: "f4", kind: "frame", visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#ffffff", fillOpacity: 1 } },
  ])("emits fill for an empty $label in Skia scene adapter", ({ node }) => {
    const doc = {
      id: "root",
      isCanvasRoot: true,
      backgroundColor: "transparent",
      width: 1000,
      height: 800,
      nodes: [node],
    };
    const elements = documentToScene(doc, { resolveImageUrl: () => null });
    expect(elements).toHaveLength(1);
    expect(elements[0].id).toBe(node.id);
    expect(elements[0].fills).toEqual([{ color: node.fill, opacity: 1 }]);
  });

  it.each([
    { label: "isFrame group", node: { id: "f1", kind: "group", isFrame: true, visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#ff3366", fillOpacity: 1 } },
    { label: "frame flag group", node: { id: "f2", kind: "group", frame: true, visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#33aa88", fillOpacity: 1 } },
    { label: "containerType frame group", node: { id: "f3", kind: "group", containerType: "frame", visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#3366ff", fillOpacity: 1 } },
    { label: "kind frame node", node: { id: "f4", kind: "frame", visible: true, x: 10, y: 20, width: 200, height: 150, fill: "#ffffff", fillOpacity: 1 } },
  ])("paints an empty $label background fill in Canvas2D drawNode", ({ node }) => {
    const fillRect = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      transform: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      fill: vi.fn(),
      fillRect,
      globalAlpha: 1,
      globalCompositeOperation: "source-over",
      fillStyle: "",
    };
    drawNode(ctx, node);
    expect(fillRect).toHaveBeenCalledWith(10, 20, 200, 150);
  });
});
