import { describe, expect, it } from "vitest";
import contrast from "../../design/contrast-utilities.cjs";
import tokens from "../../design/tokens.cjs";

const { contrastViolations } = contrast;

describe("contrast on translucent surfaces", () => {
  it("judges text on a white alpha wash against the wash, not the panel", () => {
    // `bg-white/[0.08]` is the sanctioned hover/raised surface (Design.md §0.1),
    // but backgroundFor only understood `bg-[#hex]` and `bg-neutral-N`. Every
    // such class was therefore measured against the darker panel: #707070 text
    // passes at 3.62:1 there while it is 2.90:1 on the washed surface.
    const [violation] = contrastViolations("text-[#707070] bg-white/[0.08]");
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastTextHex");
    expect(violation.data.background).not.toBe(tokens.SURFACE.panel);
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
  });

  it("reads the numeric opacity form and state variants the same way", () => {
    expect(contrastViolations("text-[#707070] bg-white/10")).toHaveLength(1);
    expect(contrastViolations("hover:text-[#707070] hover:bg-white/[0.08]")).toHaveLength(1);
  });

  it("keeps a compliant tone on the wash clean", () => {
    expect(contrastViolations("text-[#a3a3a3] bg-white/[0.08]")).toEqual([]);
  });
});
