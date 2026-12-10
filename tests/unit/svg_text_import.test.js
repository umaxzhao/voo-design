import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSvgStringToNodes } from "../../src/canvas/editor/editor_svg_import.js";
import { svgBytesToVooFile } from "../../src/canvas/store/svg_document_io.js";

const fixture = () =>
  svgBytesToVooFile(
    readFileSync(new URL("../fixtures/roundtrip/text-features.svg", import.meta.url)),
  ).document.nodes.filter((node) => node.kind === "text");

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">';

describe("SVG text features", () => {
  it("applies tspan inline styles", () => {
    const nodes = fixture();
    const styled = nodes.find((node) => node.text === "Styled");
    expect(styled).toMatchObject({ fontSize: 20, fill: "#ff0000" });
    // The unstyled sibling keeps the parent's values.
    expect(nodes.find((node) => node.text === "Plain")).toMatchObject({ fontSize: 10 });
  });

  it("advances inline tspans instead of stacking them", () => {
    const nodes = fixture();
    const styled = nodes.find((node) => node.text === "Styled");
    const plain = nodes.find((node) => node.text === "Plain");
    expect(plain.x).toBeGreaterThan(styled.x + styled.width - 1);
  });

  it("honors text-anchor on a tspan", () => {
    const mid = fixture().find((node) => node.text === "Mid");
    expect(mid.align).toBe("center");
  });

  it("maps vertical writing-mode from the attribute and the style", () => {
    const nodes = fixture();
    expect(nodes.find((node) => node.text === "V1").direction).toBe("vertical");
    expect(nodes.find((node) => node.text === "V2").direction).toBe("vertical");
  });

  it("keeps horizontal text horizontal", () => {
    const { nodes } = parseSvgStringToNodes(`${SVG_OPEN}<text x="10" y="20">Hi</text></svg>`);
    expect(nodes.find((node) => node.kind === "text").direction).toBe("horizontal");
  });
});
