import { describe, expect, it } from "vitest";
import { svgNodeTransform } from "../../src/canvas/editor/editor_svg_xml.js";

describe("SVG export precision", () => {
  it("keeps sub-pixel transform geometry", () => {
    // The rotation centre comes from the node box; rounding it to two
    // decimals visibly moves rotated and nested-viewport content on reopen.
    expect(
      svgNodeTransform({ x: 10.123456, y: 20.654321, width: 30, height: 40, rotation: 30 }),
    ).toBe('transform="rotate(30 25.123456 40.654321)"');
  });
});
