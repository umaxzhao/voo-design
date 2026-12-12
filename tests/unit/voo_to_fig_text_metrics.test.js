import { describe, it, expect } from "vitest";
import { buildFigContainer } from "../../src/canvas/figma/voo-to-fig.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_doc_factory.js";
import { createFigmaExportTemplate } from "../../src/canvas/figma/figma-schema.js";
import { serializeFigFile, parseFigFile } from "../../src/canvas/figma/fig-file.js";

describe("text metrics export", () => {
  it("writes line height as PERCENT and letter spacing as PIXELS", async () => {
    const nodes = [{ id: "t", kind: NODE_KIND.TEXT, name: "Styled", x: 0, y: 0, width: 120, height: 30,
      text: "Hi", fontSize: 20, lineHeight: 1.4, letterSpacing: 0.5 }];
    const container = buildFigContainer({ width: 400, height: 300, nodes }, await createFigmaExportTemplate());
    const reopened = await parseFigFile(await serializeFigFile(container));
    const text = reopened.message.nodeChanges.find((node) => node.type === "TEXT");
    expect(text.lineHeight).toEqual({ value: 140, units: "PERCENT" });
    expect(text.letterSpacing).toEqual({ value: 0.5, units: "PIXELS" });
  });
});
