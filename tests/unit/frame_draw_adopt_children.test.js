import { describe, expect, it, vi } from "vitest";
import { adoptEnclosedSiblingsIntoFrame } from "../../src/canvas/editor/reparent-moved-roots.js";
import { createPointerFinishDispatcher } from "../../src/canvas/editor/editor_pointer_finish.js";

function makeDoc(nodes) {
  return {
    id: "doc-1",
    width: 2400,
    height: 2400,
    isCanvasRoot: true,
    nodes,
  };
}

describe("Figma-style Frame draw adoption", () => {
  it("adopts enclosed sibling images into a newly drawn Frame and places them above the Frame", () => {
    const imgA = { id: "img-a", kind: "image", x: 200, y: 200, width: 300, height: 500, visible: true };
    const imgB = { id: "img-b", kind: "image", x: 560, y: 200, width: 300, height: 500, visible: true };
    const outside = { id: "img-out", kind: "image", x: 1600, y: 200, width: 300, height: 500, visible: true };
    const drawnFrame = {
      id: "frame-1",
      kind: "group",
      frame: true,
      isFrame: true,
      name: "Frame",
      x: 100,
      y: 100,
      width: 900,
      height: 700,
      fill: "#999999",
      visible: true,
    };

    const doc = makeDoc([imgA, imgB, outside, drawnFrame]);
    const next = adoptEnclosedSiblingsIntoFrame(doc, drawnFrame.id);

    const nextA = next.nodes.find((n) => n.id === "img-a");
    const nextB = next.nodes.find((n) => n.id === "img-b");
    const nextOut = next.nodes.find((n) => n.id === "img-out");
    const frameIdx = next.nodes.findIndex((n) => n.id === "frame-1");
    const idxA = next.nodes.findIndex((n) => n.id === "img-a");
    const idxB = next.nodes.findIndex((n) => n.id === "img-b");

    expect(nextA.parentId).toBe("frame-1");
    expect(nextB.parentId).toBe("frame-1");
    expect(nextOut.parentId).toBeUndefined();
    // Adopted children must paint after (on top of) the Frame surface, preserving relative order.
    expect(frameIdx).toBeLessThan(idxA);
    expect(idxA).toBeLessThan(idxB);
  });

  it("skips locked, hidden, or larger-than-frame background siblings", () => {
    const backdrop = { id: "bg", kind: "image", x: 0, y: 0, width: 1920, height: 1080, visible: true };
    const locked = { id: "locked-img", kind: "image", x: 200, y: 200, width: 120, height: 120, visible: true, locked: true };
    const hidden = { id: "hidden-img", kind: "image", x: 220, y: 220, width: 120, height: 120, visible: false };
    const smallFrame = {
      id: "frame-small",
      kind: "group",
      frame: true,
      isFrame: true,
      x: 150,
      y: 150,
      width: 400,
      height: 400,
      visible: true,
    };

    const doc = makeDoc([backdrop, locked, hidden, smallFrame]);
    const next = adoptEnclosedSiblingsIntoFrame(doc, smallFrame.id);
    expect(next).toBe(doc);
  });

  it("adopts enclosed frames into a newly drawn Section on pointerup", () => {
    const frameA = { id: "frame-a", kind: "group", frame: true, isFrame: true, name: "Frame 1", x: 180, y: 180, width: 220, height: 320, visible: true };
    const frameB = { id: "frame-b", kind: "group", frame: true, isFrame: true, name: "Frame 2", x: 460, y: 180, width: 220, height: 320, visible: true };
    const drawnSection = {
      id: "section-drawn",
      kind: "group",
      isSection: true,
      frame: false,
      containerType: "section",
      x: 100,
      y: 100,
      width: 700,
      height: 500,
      visible: true,
    };
    let currentDoc = makeDoc([frameA, frameB, drawnSection]);
    const api = {
      getDocument: () => currentDoc,
      setDoc: vi.fn((nextDoc) => {
        currentDoc = nextDoc;
      }),
      select: vi.fn(),
      commit: vi.fn(),
      removeNode: vi.fn(),
    };

    const { finishGesture } = createPointerFinishDispatcher({ api, setLastBrushPoint: vi.fn() });
    finishGesture({ type: "pointerup" }, { kind: "shape", id: drawnSection.id });

    expect(api.setDoc).toHaveBeenCalledTimes(1);
    const nextA = currentDoc.nodes.find((n) => n.id === "frame-a");
    const nextB = currentDoc.nodes.find((n) => n.id === "frame-b");
    expect(nextA.parentId).toBe("section-drawn");
    expect(nextB.parentId).toBe("section-drawn");
    // Frames stay frames when adopted, they are not flattened.
    expect(nextA.isFrame).toBe(true);
    expect(nextA.name).toBe("Frame 1");
    expect(nextB.isFrame).toBe(true);
  });

  it("adopts enclosed images on real pointerup via createPointerFinishDispatcher", () => {
    const imgA = { id: "img-a", kind: "image", x: 180, y: 180, width: 220, height: 320, visible: true };
    const imgB = { id: "img-b", kind: "image", x: 460, y: 180, width: 220, height: 320, visible: true };
    const drawnFrame = {
      id: "frame-drawn",
      kind: "group",
      frame: true,
      x: 100,
      y: 100,
      width: 700,
      height: 500,
      visible: true,
    };
    let currentDoc = makeDoc([imgA, imgB, drawnFrame]);
    const api = {
      getDocument: () => currentDoc,
      setDoc: vi.fn((nextDoc) => {
        currentDoc = nextDoc;
      }),
      select: vi.fn(),
      commit: vi.fn(),
      removeNode: vi.fn(),
    };

    const { finishGesture } = createPointerFinishDispatcher({ api, setLastBrushPoint: vi.fn() });
    finishGesture({ type: "pointerup" }, { kind: "shape", id: drawnFrame.id });

    expect(api.setDoc).toHaveBeenCalledTimes(1);
    expect(currentDoc.nodes.find((n) => n.id === "img-a")?.parentId).toBe("frame-drawn");
    expect(currentDoc.nodes.find((n) => n.id === "img-b")?.parentId).toBe("frame-drawn");
    expect(api.select).toHaveBeenCalledWith("frame-drawn");
    expect(api.commit).toHaveBeenCalled();
  });
});
