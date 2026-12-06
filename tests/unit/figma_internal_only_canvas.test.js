import { describe, expect, it } from "vitest";
import { figmaMessageToPages } from "../../src/canvas/figma/figma-to-voo.js";

describe("Figma Internal Only Canvas filtering", () => {
  it("skips hidden internalOnly canvases while still expanding instances backed by their symbols", () => {
    const message = {
      nodeChanges: [
        { guid: { sessionID: 0, localID: 0 }, type: "DOCUMENT", name: "Document" },
        {
          guid: { sessionID: 0, localID: 1 },
          parentIndex: { guid: { sessionID: 0, localID: 0 }, position: "!" },
          type: "CANVAS",
          name: "Page 1",
        },
        {
          guid: { sessionID: 0, localID: 2 },
          parentIndex: { guid: { sessionID: 0, localID: 0 }, position: "\"" },
          type: "CANVAS",
          name: "Internal Only Canvas",
          internalOnly: true,
        },
        {
          guid: { sessionID: 1, localID: 10 },
          parentIndex: { guid: { sessionID: 0, localID: 2 }, position: "!" },
          type: "SYMBOL",
          name: "ButtonSymbol",
          size: { x: 120, y: 40 },
          transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
          fillPaints: [{ type: "SOLID", color: { r: 0.2, g: 0.5, b: 1, a: 1 }, opacity: 1, visible: true }],
        },
        {
          guid: { sessionID: 1, localID: 20 },
          parentIndex: { guid: { sessionID: 0, localID: 1 }, position: "!" },
          type: "INSTANCE",
          name: "PrimaryButton",
          symbolData: { symbolID: { sessionID: 1, localID: 10 } },
          size: { x: 120, y: 40 },
          transform: { m00: 1, m01: 0, m02: 50, m10: 0, m11: 1, m12: 60 },
        },
      ],
    };

    const mapped = figmaMessageToPages(message);
    expect(mapped.pages).toHaveLength(1);
    expect(mapped.pages[0].label).toBe("Page 1");
    expect(mapped.pages[0].nodes.some((n) => n.name === "PrimaryButton")).toBe(true);
    expect(mapped.pages[0].nodes.some((n) => n.name === "ButtonSymbol")).toBe(false);
  });
});
