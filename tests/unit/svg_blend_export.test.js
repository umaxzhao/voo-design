import { describe, expect, it } from "vitest";
import { documentToSvg } from "../../src/canvas/editor/editor_svg.js";

const doc = (nodes) => ({ width: 200, height: 160, backgroundColor: "#ffffff", nodes });

describe("SVG blend fidelity", () => {
  it("keeps a vector layer's blend mode instead of dropping it", () => {
    const svg = documentToSvg(doc([
      { id: "r1", kind: "rect", visible: true, x: 10, y: 10, width: 80, height: 60,
        fill: "#ff0000", opacity: 1, rotation: 0, blendMode: "multiply" },
    ]));
    expect(svg).toContain("mix-blend-mode:multiply");
    expect(svg).toContain("isolation:isolate");
  });

  it("leaves normal layers unwrapped", () => {
    const svg = documentToSvg(doc([
      { id: "r2", kind: "rect", visible: true, x: 10, y: 10, width: 80, height: 60,
        fill: "#00ff00", opacity: 1, rotation: 0 },
    ]));
    expect(svg).not.toContain("mix-blend-mode");
  });
});
