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

  it("measures an allowed named tone against the wash it sits on", () => {
    // neutral-500 is the floor for auxiliary text because it clears 3:1 on the
    // panel (3.78:1). The wash is lighter than the panel, and on bg-white/10
    // the same tone is 2.86:1, so the named-tone rule has the exact hole the
    // arbitrary-hex rule just closed: it assumes one ground for every surface.
    const [violation] = contrastViolations("text-neutral-500 bg-white/10");
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastTextTone");
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
    expect(violation.data.replacement).toBe("text-neutral-400");
  });

  it("leaves named tones to the static rule where it already rejects them", () => {
    // neutral-600 is reported by DARK_TEXT_NEUTRAL; measuring it here too would
    // double every finding the gate already makes.
    expect(contrastViolations("text-neutral-600")).toEqual([]);
  });

  it("keeps named tones that clear the floor on the wash clean", () => {
    expect(contrastViolations("text-neutral-500")).toEqual([]);
    expect(contrastViolations("text-neutral-400 bg-white/10")).toEqual([]);
  });

  it("measures text on a semantic surface class against that surface", () => {
    // Design.md §2 prefers `bg-surface-raised` / `bg-surface-hover` over raw
    // neutral steps, but backgroundFor only understood hex, neutral-N and the
    // white/black washes: a semantic surface fell back to the panel. That is
    // the darker ground, so `text-neutral-500` passed at 3.78:1 while it is
    // 2.22:1 on `bg-surface-hover` (#404040).
    const [violation] = contrastViolations("text-neutral-500 bg-surface-hover");
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastTextTone");
    expect(violation.data.background).toBe(tokens.SURFACE.hover);
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
  });

  it("keeps a compliant tone on a semantic surface clean", () => {
    expect(contrastViolations("text-neutral-400 bg-surface-raised")).toEqual([]);
  });

  it("lets a state background replace the resting one instead of stacking on it", () => {
    // `disabled:bg-white/[0.08]` overrides `bg-white` on the same element; it
    // does not paint a wash on top of it. Compositing over the resting colour
    // measured disabled:text-neutral-400 against white (2.52:1) rather than
    // the wash it actually sits on (5.69:1).
    expect(
      contrastViolations(
        "bg-white disabled:bg-white/[0.08] disabled:text-neutral-400",
      ),
    ).toEqual([]);
  });
});
