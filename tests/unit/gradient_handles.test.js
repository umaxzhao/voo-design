import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  dragGradientEndpoint,
  dragGradientLine,
  dragGradientStop,
  gradientControlGrab,
  gradientFillPatch,
  gradientLineGeometry,
  nodeGradientFill,
  rotatePointAround,
} from "../../src/canvas/editor/editor_pointer_gradient.js";
import { parseGradient } from "../../src/canvas/color_picker/gradient_fill.js";

function makeRect(overrides = {}) {
  return {
    id: "rect-1",
    kind: "rect",
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    rotation: 0,
    fill: "linear-gradient(135deg, #ff0000 0%, #0000ff 100%)",
    ...overrides,
  };
}

describe("on-canvas gradient handles", () => {
  it("updates both voo-gradient-line and CSS angle when dragging linear endpoints", () => {
    const node = makeRect();
    const { line } = gradientLineGeometry(node, parseGradient(node.fill));
    const grab = gradientControlGrab(node, { x: line.endX, y: line.endY }, 10);
    expect(grab?.kind).toBe("gradientEndpoint");
    expect(grab?.which).toBe("end");

    // Drag end horizontally to the right of start -> 90deg.
    const nextFill = dragGradientEndpoint(grab, {
      x: line.startX + 120,
      y: line.startY,
    });
    const parsed = parseGradient(nextFill);
    expect(parsed.type).toBe("linear");
    expect(parsed.angle).toBe("90deg");
    expect(parsed.geometry.endX).toBeGreaterThan(parsed.geometry.startX);
    expect(parsed.geometry.endY).toBeCloseTo(parsed.geometry.startY, 2);
  });

  it("updates fills stack and mirrored fill when node uses Figma-style fills array", () => {
    const gradient = "linear-gradient(135deg, #ff0000 0%, #0000ff 100%)";
    const node = makeRect({
      fill: gradient,
      fills: [
        { id: "p-0", fill: "#111111", opacity: 1, visible: true, blendMode: "source-over" },
        { id: "p-1", fill: gradient, opacity: 1, visible: true, blendMode: "source-over" },
      ],
    });
    const active = nodeGradientFill(node);
    expect(active?.fillIndex).toBe(1);

    const { line } = gradientLineGeometry(node, parseGradient(gradient));
    const grab = gradientControlGrab(node, { x: line.endX, y: line.endY }, 10);
    expect(grab?.fillIndex).toBe(1);

    const nextFill = dragGradientEndpoint(grab, { x: line.startX + 100, y: line.startY });
    const patch = gradientFillPatch(grab, nextFill);
    expect(patch.fills[0].fill).toBe("#111111");
    expect(patch.fills[1].fill).toBe(nextFill);
    expect(patch.fill).toBe("#111111");

    // Single-entry fills stack updates both fills[0].fill and node.fill.
    const singleNode = makeRect({
      fill: gradient,
      fills: [{ id: "p-0", fill: gradient, opacity: 1, visible: true, blendMode: "source-over" }],
    });
    const singleGrab = gradientControlGrab(singleNode, { x: line.endX, y: line.endY }, 10);
    const singlePatch = gradientFillPatch(singleGrab, nextFill);
    expect(singlePatch.fills[0].fill).toBe(nextFill);
    expect(singlePatch.fill).toBe(nextFill);
  });

  it("moves center and resizes radius for radial gradients", () => {
    const node = makeRect({
      fill: "radial-gradient(ellipse 50% 50% at 50% 50%, #ff0000 0%, #0000ff 100%)",
    });
    const parsed0 = parseGradient(node.fill);
    const { line } = gradientLineGeometry(node, parsed0);
    // Start handle sits at center (200, 150).
    expect(line.startX).toBeCloseTo(200, 2);
    expect(line.startY).toBeCloseTo(150, 2);

    const startGrab = gradientControlGrab(node, { x: line.startX, y: line.startY }, 10);
    expect(startGrab?.kind).toBe("gradientEndpoint");
    expect(startGrab?.which).toBe("start");
    const movedFill = dragGradientEndpoint(startGrab, { x: 150, y: 125 });
    const movedParsed = parseGradient(movedFill);
    expect(movedParsed.geometry.centerX).toBeCloseTo(25, 1);
    expect(movedParsed.geometry.centerY).toBeCloseTo(25, 1);

    const endGrab = gradientControlGrab(node, { x: line.endX, y: line.endY }, 10);
    expect(endGrab?.kind).toBe("gradientEndpoint");
    expect(endGrab?.which).toBe("end");
    const resizedFill = dragGradientEndpoint(endGrab, { x: 280, y: 150 });
    const resizedParsed = parseGradient(resizedFill);
    expect(resizedParsed.geometry.width).toBeCloseTo(80, 1);

    const lineGrab = gradientControlGrab(
      node,
      { x: (line.startX + line.endX) / 2, y: line.startY },
      10,
    );
    expect(lineGrab?.kind).toBe("gradientLine");
    const translatedFill = dragGradientLine(lineGrab, {
      x: (line.startX + line.endX) / 2 + 20,
      y: line.startY + 10,
    });
    const translatedParsed = parseGradient(translatedFill);
    expect(translatedParsed.geometry.centerX).toBeCloseTo(60, 1);
    expect(translatedParsed.geometry.centerY).toBeCloseTo(60, 1);
  });

  it("rotates angle and moves center for angular (conic) gradients", () => {
    const node = makeRect({
      fill: "conic-gradient(from 0deg at 50% 50%, #ff0000 0%, #0000ff 100%)",
    });
    const { line } = gradientLineGeometry(node, parseGradient(node.fill));
    const endGrab = gradientControlGrab(node, { x: line.endX, y: line.endY }, 10);
    expect(endGrab?.kind).toBe("gradientEndpoint");
    expect(endGrab?.which).toBe("end");

    // Drag end handle directly below center -> 180deg.
    const nextFill = dragGradientEndpoint(endGrab, { x: 200, y: 200 });
    const parsed = parseGradient(nextFill);
    expect(parsed.type).toBe("angular");
    expect(parsed.angle).toBe("180deg");
  });

  it("grabs rotated node gradient handles in document space and drags stops accurately", () => {
    const node = makeRect({
      rotation: 90,
      fill: "linear-gradient(90deg, #ff0000 0%, #00ff00 50%, #0000ff 100%)",
    });
    const { line } = gradientLineGeometry(node, parseGradient(node.fill));
    const center = { x: node.x + node.width / 2, y: node.y + node.height / 2 };
    const rotatedEnd = rotatePointAround({ x: line.endX, y: line.endY }, center, 90);

    const grab = gradientControlGrab(node, rotatedEnd, 10);
    expect(grab?.kind).toBe("gradientEndpoint");
    expect(grab?.which).toBe("end");

    const midStopLocal = {
      x: (line.startX + line.endX) / 2,
      y: (line.startY + line.endY) / 2,
    };
    const rotatedMid = rotatePointAround(midStopLocal, center, 90);
    const stopGrab = gradientControlGrab(node, rotatedMid, 10);
    expect(stopGrab?.kind).toBe("gradientStop");
    expect(stopGrab?.index).toBe(1);

    const quarterLocal = {
      x: line.startX + (line.endX - line.startX) * 0.25,
      y: line.startY + (line.endY - line.startY) * 0.25,
    };
    const rotatedQuarter = rotatePointAround(quarterLocal, center, 90);
    const nextFill = dragGradientStop(stopGrab, rotatedQuarter);
    const parsed = parseGradient(nextFill);
    expect(parsed.stops[1].position).toBe(25);
  });

  it("magnetically snaps endpoints to shape edges, corners, and midpoints", () => {
    const node = makeRect(); // x: 100..300 (w=200), y: 100..200 (h=100)
    const { line } = gradientLineGeometry(node, parseGradient(node.fill));
    const endGrab = gradientControlGrab(node, { x: line.endX, y: line.endY }, 10);

    // Near top-right corner (295, 104) -> snaps cleanly to (100%, 0%).
    const cornerFill = dragGradientEndpoint(endGrab, { x: 295, y: 104 }, false, { zoom: 1 });
    const cornerParsed = parseGradient(cornerFill);
    expect(cornerParsed.geometry.endX).toBe(100);
    expect(cornerParsed.geometry.endY).toBe(0);

    // Near bottom edge, away from midpoint/corners (160, 196) -> Y snaps to 100%, X stays free (30%).
    const edgeFill = dragGradientEndpoint(endGrab, { x: 160, y: 196 }, false, { zoom: 1 });
    const edgeParsed = parseGradient(edgeFill);
    expect(edgeParsed.geometry.endX).toBeCloseTo(30, 1);
    expect(edgeParsed.geometry.endY).toBe(100);

    // Near top midpoint (203, 103) -> snaps to (50%, 0%).
    const midFill = dragGradientEndpoint(endGrab, { x: 203, y: 103 }, false, { zoom: 1 });
    const midParsed = parseGradient(midFill);
    expect(midParsed.geometry.endX).toBe(50);
    expect(midParsed.geometry.endY).toBe(0);

    // Alt key (edgeSnap: false) bypasses edge snapping.
    const freeFill = dragGradientEndpoint(endGrab, { x: 295, y: 104 }, false, {
      zoom: 1,
      edgeSnap: false,
    });
    const freeParsed = parseGradient(freeFill);
    expect(freeParsed.geometry.endX).toBeCloseTo(97.5, 1);
    expect(freeParsed.geometry.endY).toBeCloseTo(4, 1);
  });

  it("does not render GradientAngleControl in FigmaColorPicker", () => {
    const pickerPath = path.resolve(
      process.cwd(),
      "src/canvas/color_picker/FigmaColorPicker.jsx",
    );
    const source = fs.readFileSync(pickerPath, "utf8");
    expect(source).not.toContain("GradientAngleControl");
  });
});
