import { beforeEach, describe, expect, it, vi } from "vitest";
import { editModel3d } from "../../src/canvas/agent/canvas_tools_model3d.js";

if (typeof globalThis.window === "undefined") globalThis.window = {};

describe("edit_model3d agent tool", () => {
  let doc;
  let engine;
  beforeEach(() => {
    doc = {
      nodes: [{ id: "m", kind: "model3d", name: "Model", model: { camera: { azimuth: 32 } } }],
      timeline: { duration: 5, fps: 30 },
    };
    engine = {
      getNode: (id) => doc.nodes.find((node) => node.id === id),
      getDocument: () => doc,
      updateNode: vi.fn((id, patch) => {
        doc = { ...doc, nodes: doc.nodes.map((node) => (node.id === id ? { ...node, ...patch } : node)) };
      }),
      setDoc: vi.fn((next) => { doc = next; }),
      commitEditorDocument: vi.fn(),
    };
    globalThis.window.__vooEditor = engine;
  });

  it("updates material and camera on the existing 3D layer", async () => {
    await editModel3d({ nodeId: "m", camera: { azimuth: 90 }, metalness: 0.5, color: "#ff0000" });
    expect(engine.updateNode).toHaveBeenCalledWith("m", {
      model: expect.objectContaining({
        camera: expect.objectContaining({ azimuth: 90 }),
        metalness: 0.5,
        color: "#ff0000",
      }),
    });
    expect(engine.commitEditorDocument).toHaveBeenCalled();
  });

  it("writes one Motion keyframe instead of the base model", async () => {
    const result = await editModel3d({
      nodeId: "m",
      keyframe: { property: "cameraAzimuth", time: 1, value: 45 },
    });
    expect(result.keyframe).toEqual({ property: "cameraAzimuth", time: 1, value: 45 });
    expect(engine.setDoc).toHaveBeenCalled();
    expect(doc.nodes[0].animations[0]).toMatchObject({
      property: "cameraAzimuth",
      keyframes: [{ time: 1, value: 45 }],
    });
  });

  it("rejects a non-3D target", async () => {
    doc = { nodes: [{ id: "rect", kind: "rect" }] };
    await expect(editModel3d({ nodeId: "rect" })).rejects.toThrow(/model3d/);
  });
});
