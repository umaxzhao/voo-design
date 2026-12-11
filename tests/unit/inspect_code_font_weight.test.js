// The Inspect panel must never print an invalid CSS/Tailwind font weight for
// the text defaults ("normal"/"bold" are stored keywords, not numbers).
import { describe, expect, it } from "vitest";
import { inspectCss, inspectTailwind } from "../../src/canvas/editor/inspect_code.js";

const textNode = (fontWeight) => ({
  id: "t1",
  kind: "text",
  x: 0,
  y: 0,
  width: 200,
  height: 40,
  fill: "#ffffff",
  fontFamily: "Inter",
  fontSize: 24,
  fontWeight,
});

describe("inspect code font weight", () => {
  it("maps the default 'normal' weight to 400 instead of NaN", () => {
    const css = inspectCss(textNode("normal"));
    expect(css).toContain("font-weight: 400;");
    expect(css).not.toContain("NaN");
    const tw = inspectTailwind(textNode("normal"));
    expect(tw).toContain("font-[400]");
    expect(tw).not.toContain("NaN");
  });

  it("maps 'bold' to 700", () => {
    expect(inspectCss(textNode("bold"))).toContain("font-weight: 700;");
    expect(inspectTailwind(textNode("bold"))).toContain("font-[700]");
  });

  it("keeps numeric weights", () => {
    expect(inspectCss(textNode("500"))).toContain("font-weight: 500;");
    expect(inspectTailwind(textNode("500"))).toContain("font-[500]");
  });
});
