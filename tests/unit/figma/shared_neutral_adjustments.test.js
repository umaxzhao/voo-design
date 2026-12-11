import { describe, expect, it } from "vitest";
import { serializeFigFile } from "../../../src/canvas/figma/fig-file.js";
import { loadFigmaSchema } from "../../../src/canvas/figma/figma-schema.js";
import { figBytesToVooFileStreaming } from "../../../src/canvas/figma/figma-to-voo.js";
import {
  createDefaultAdjustments,
  freezeSharedAdjustments,
  NEUTRAL_ADJUSTMENTS,
} from "../../../src/canvas/editor/scene_doc_factory.js";

const guid = (localID) => ({ sessionID: 0, localID });
const positionKey = (index) =>
  String.fromCharCode(33 + Math.floor(index / 94)) + String.fromCharCode(33 + (index % 94));

function change(localID, parentLocalID, position, props) {
  return {
    guid: guid(localID),
    ...(parentLocalID === null ? {} : { parentIndex: { guid: guid(parentLocalID), position } }),
    ...props,
  };
}

/** A frame with `count` rectangle layers, written through the real Kiwi schema. */
async function figBytes(count) {
  const nodeChanges = [
    change(0, null, "", { type: "DOCUMENT", name: "Doc" }),
    change(1, 0, "!", { type: "CANVAS", name: "Page 1" }),
    change(2, 1, "!", {
      type: "FRAME", name: "Board",
      transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
      size: { x: 400, y: 300 },
    }),
    ...Array.from({ length: count }, (_, index) => change(3 + index, 2, positionKey(index), {
      type: "RECTANGLE", name: `Rect ${index}`,
      transform: { m00: 1, m01: 0, m02: (index % 10) * 30, m10: 0, m11: 1, m12: Math.floor(index / 10) * 25 },
      size: { x: 20, y: 16 },
      fillPaints: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    })),
  ];
  return serializeFigFile({ version: 106, schema: await loadFigmaSchema(), message: { nodeChanges } });
}

describe("shared neutral adjustments", () => {
  it("imports every layer with one neutral record and unchanged serialization", async () => {
    const { vooFile } = await figBytesToVooFileStreaming(await figBytes(200));
    const nodes = vooFile.document.pages[0].sceneDoc.nodes;
    const records = new Set(nodes.map((node) => node.adjustments).filter(Boolean));
    expect(nodes.length).toBeGreaterThan(200);
    expect(records.size).toBe(1);
    expect([...records][0]).toBe(NEUTRAL_ADJUSTMENTS);
    expect(Object.isFrozen(NEUTRAL_ADJUSTMENTS)).toBe(true);

    // Expanding the shared record back to the original per-node copies must
    // serialize byte for byte the same document.
    const expanded = nodes.map((node) => node.adjustments
      ? { ...node, adjustments: createDefaultAdjustments() }
      : node);
    expect(JSON.stringify(expanded)).toBe(JSON.stringify(nodes));
  });

  it("re-freezes the shared record after a structured clone", async () => {
    const { vooFile } = await figBytesToVooFileStreaming(await figBytes(200));
    const transferred = structuredClone(vooFile);
    const nodes = transferred.document.pages[0].sceneDoc.nodes;
    const shared = nodes.find((node) => node.adjustments)?.adjustments;
    expect(nodes.filter((node) => node.adjustments === shared).length).toBeGreaterThan(1);
    // PostMessage preserves aliasing but not frozenness.
    expect(Object.isFrozen(shared)).toBe(false);
    freezeSharedAdjustments(transferred.document);
    expect(Object.isFrozen(shared)).toBe(true);
    expect(Object.isFrozen(shared.brightness)).toBe(true);
  });
});
