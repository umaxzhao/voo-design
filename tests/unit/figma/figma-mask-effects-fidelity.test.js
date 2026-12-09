import { describe, expect, it } from "vitest";
import { figmaMessageToPages } from "../../../src/canvas/figma/figma-to-voo.js";
import { normalizeEffects } from "../../../src/canvas/editor/scene_model_text_effects.js";
import { maskBasePaint } from "../../../src/canvas/editor/mask-base.js";

const guid = (localID) => ({ sessionID: 0, localID });
const solid = (r, g, b, a = 1) => ({ type: "SOLID", color: { r, g, b, a }, opacity: 1, visible: true });
const identity = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };

function message(nodeChanges) {
  return { nodeChanges };
}

function baseNodes() {
  return [
    { guid: guid(0), type: "DOCUMENT", name: "Doc" },
    { guid: guid(1), type: "CANVAS", name: "Page 1", parentIndex: { guid: guid(0), position: "!" } },
    { guid: guid(2), type: "FRAME", name: "Frame", parentIndex: { guid: guid(1), position: "!" },
      transform: identity, size: { x: 400, y: 300 }, fillPaints: [solid(1, 1, 1)] },
  ];
}

describe("Figma mask and effect fidelity", () => {
  it("keeps an OUTLINE mask distinct from an alpha mask", () => {
    const nodes = baseNodes();
    nodes.push(
      { guid: guid(3), type: "RECTANGLE", name: "Outline mask", parentIndex: { guid: guid(2), position: "!" },
        mask: true, maskType: "OUTLINE", transform: identity, size: { x: 100, y: 80 },
        fillPaints: [solid(1, 0, 0)], strokePaints: [solid(0, 0, 0)], strokeWeight: 4 },
      { guid: guid(4), type: "RECTANGLE", name: "Masked", parentIndex: { guid: guid(2), position: '"' },
        transform: identity, size: { x: 120, y: 90 }, fillPaints: [solid(0, 1, 0)] },
    );
    const page = figmaMessageToPages(message(nodes)).pages[0];
    const mask = page.nodes.find((node) => node.maskBase);
    expect(mask.maskType).toBe("outline");
    expect(page.nodes.find((node) => node.name === "Masked").clipTo).toBe(mask.id);
  });

  it("keeps every drop and inner shadow, not only the first", () => {
    const nodes = baseNodes();
    nodes.push({ guid: guid(3), type: "RECTANGLE", name: "Multi", parentIndex: { guid: guid(2), position: "!" },
      transform: identity, size: { x: 50, y: 50 }, fillPaints: [solid(0, 0, 1)],
      effects: [
        { type: "DROP_SHADOW", visible: true, radius: 8, spread: 1, color: { r: 0, g: 0, b: 0, a: 0.5 }, offset: { x: 2, y: 3 } },
        { type: "DROP_SHADOW", visible: true, radius: 14, spread: 0, color: { r: 1, g: 0, b: 0, a: 0.4 }, offset: { x: -2, y: 4 } },
        { type: "INNER_SHADOW", visible: true, radius: 5, color: { r: 0, g: 0, b: 1, a: 0.5 }, offset: { x: 1, y: 1 } },
        { type: "INNER_SHADOW", visible: true, radius: 3, color: { r: 0, g: 1, b: 0, a: 0.5 }, offset: { x: -1, y: -1 } },
        { type: "DROP_SHADOW", visible: false, radius: 30, color: { r: 1, g: 1, b: 0, a: 1 }, offset: { x: 0, y: 0 } },
      ] });
    const node = figmaMessageToPages(message(nodes)).pages[0].nodes.find((item) => item.name === "Multi");
    expect(node.effects.shadows).toHaveLength(2);
    expect(node.effects.shadows.map((shadow) => shadow.blur)).toEqual([8, 14]);
    expect(node.effects.shadow.blur).toBe(8);
    expect(node.effects.innerShadows).toHaveLength(2);
    expect(node.effects.innerShadows.map((shadow) => shadow.blur)).toEqual([5, 3]);
    expect(node.effects.innerShadow.blur).toBe(5);
  });

  it("keeps a blend mode per paint", () => {
    const nodes = baseNodes();
    nodes.push({ guid: guid(3), type: "RECTANGLE", name: "Paints", parentIndex: { guid: guid(2), position: "!" },
      transform: identity, size: { x: 40, y: 40 },
      fillPaints: [
        { ...solid(1, 0, 0), blendMode: "MULTIPLY" },
        { ...solid(0, 0, 1), blendMode: "SCREEN" },
      ] });
    const node = figmaMessageToPages(message(nodes)).pages[0].nodes.find((item) => item.name === "Paints");
    expect(node.fills.map((paint) => paint.blendMode)).toEqual(["multiply", "screen"]);
  });

  it("keeps every stroke paint, not only the first solid one", () => {
    const nodes = baseNodes();
    nodes.push({ guid: guid(3), type: "RECTANGLE", name: "Stroked", parentIndex: { guid: guid(2), position: "!" },
      transform: identity, size: { x: 40, y: 40 }, fillPaints: [solid(1, 1, 1)],
      strokePaints: [{ ...solid(0, 0, 0), opacity: 0.8 }, { ...solid(1, 0, 0), blendMode: "SCREEN", opacity: 0.5 }],
      strokeWeight: 3 });
    const node = figmaMessageToPages(message(nodes)).pages[0].nodes.find((item) => item.name === "Stroked");
    expect(node.stroke).toBe("#000000");
    expect(node.strokeWidth).toBe(3);
    expect(node.strokes).toHaveLength(2);
    expect(node.strokes[1].stroke).toBe("#ff0000");
    expect(node.strokes[1].blendMode).toBe("screen");
    expect(node.strokes[1].strokeOpacity).toBe(0.5);
  });

  it("keeps a dashed frame stroke on its background layer", () => {
    const nodes = baseNodes();
    nodes[2] = { ...nodes[2], strokePaints: [solid(0, 0, 0)], strokeWeight: 2, dashPattern: [10, 5] };
    const page = figmaMessageToPages(message(nodes)).pages[0];
    const background = page.nodes.find((item) => item.name === "Frame Background");
    expect(background).toBeTruthy();
    expect(background.strokeDash).toEqual([10, 5]);
    expect(background.strokeWidth).toBe(2);
  });

  it("keeps independent corner radii and every stroke alignment", () => {
    const nodes = baseNodes();
    nodes.push(
      { guid: guid(3), type: "RECTANGLE", name: "Corners", parentIndex: { guid: guid(2), position: "!" },
        transform: identity, size: { x: 40, y: 40 }, fillPaints: [solid(1, 1, 1)],
        rectangleTopLeftCornerRadius: 10, rectangleTopRightCornerRadius: 20,
        rectangleBottomRightCornerRadius: 30, rectangleBottomLeftCornerRadius: 40 },
      { guid: guid(4), type: "RECTANGLE", name: "Outside", parentIndex: { guid: guid(2), position: '"' },
        transform: identity, size: { x: 20, y: 20 }, fillPaints: [solid(0, 0, 0)],
        strokePaints: [solid(0, 0, 0)], strokeWeight: 2, strokeAlign: "OUTSIDE" },
      { guid: guid(5), type: "RECTANGLE", name: "Centre", parentIndex: { guid: guid(2), position: "#" },
        transform: identity, size: { x: 20, y: 20 }, fillPaints: [solid(0, 0, 0)],
        strokePaints: [solid(0, 0, 0)], strokeWeight: 2, strokeAlign: "CENTER" },
    );
    const page = figmaMessageToPages(message(nodes)).pages[0];
    expect(page.nodes.find((item) => item.name === "Corners").cornerRadius).toEqual({ tl: 10, tr: 20, br: 30, bl: 40 });
    expect(page.nodes.find((item) => item.name === "Outside").strokeAlign).toBe("outside");
    expect(page.nodes.find((item) => item.name === "Centre").strokeAlign).toBe("center");
  });

  it("normalises shadow arrays and paints outline masks as a stroke", () => {
    const effects = normalizeEffects({
      shadow: { enabled: true, blur: 4, color: "#000000" },
      shadows: [{ enabled: true, blur: 4 }, { enabled: true, blur: 9, spread: 2 }],
      innerShadows: [{ enabled: true, blur: 3 }],
    });
    expect(effects.shadows.map((shadow) => shadow.blur)).toEqual([4, 9]);
    expect(effects.shadows[1].spread).toBe(2);
    expect(effects.innerShadows).toHaveLength(1);
    const base = { id: "m", kind: "rect", fill: "#ff0000", fillOpacity: 1, strokeWidth: 6, maskType: "outline" };
    const paint = maskBasePaint(base);
    expect(paint.fillHidden).toBe(true);
    expect(paint.fillOpacity).toBe(0);
    expect(paint.strokeWidth).toBe(6);
    expect(maskBasePaint({ ...base, maskType: "luminance" })).toEqual({ ...base, maskType: "luminance" });
  });
});
