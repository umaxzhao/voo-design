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

  it("measures white alpha text against the surface it sits on", () => {
    // `text-white/30` is 2.72:1 on the panel, under the 3:1 floor for auxiliary
    // text and icons, but neither rule saw it: the static tone rule only knows
    // neutral-600 and darker, and the hex rule needs a hex. Alpha text is still
    // text, so it is measured like every other tone.
    const [violation] = contrastViolations("text-white/30");
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastTextAlpha");
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
    // The first 5% step that clears the floor: on the panel white/40 is 3.84:1,
    // the alpha equivalent of neutral-500 (3.78:1), the documented floor.
    expect(violation.data.replacement).toBe("text-white/40");
  });

  it("measures white alpha text against a wash or a semantic surface too", () => {
    // The wash is lighter than the panel (2.65:1) and the semantic surface
    // lighter still (2.38:1 on hover), so the ground is read the same way as
    // for every other foreground.
    const [wash] = contrastViolations("text-white/30 bg-white/[0.08]");
    expect(wash.data.background).not.toBe(tokens.SURFACE.panel);
    const [surface] = contrastViolations("text-white/30 bg-surface-hover");
    expect(surface.data.background).toBe(tokens.SURFACE.hover);
  });

  it("holds white alpha placeholders to the 4.5:1 body floor", () => {
    const [violation] = contrastViolations("placeholder:text-white/40");
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastPlaceholderAlpha");
    // white/50 clears 4.5:1 on the panel but not on the hover surface, so the
    // suggestion is the first step that is legible on either.
    expect(violation.data.replacement).toBe("placeholder:text-white/60");
  });

  it("keeps a legible white alpha tone clean", () => {
    expect(contrastViolations("text-white/60")).toEqual([]);
    expect(contrastViolations("hover:text-white/75")).toEqual([]);
    expect(contrastViolations("text-white")).toEqual([]);
  });

  it("measures black alpha text only when the ground is light", () => {
    // This UI is dark-only, so white text always sits on a surface. Black text
    // is the pattern for a light chip (`bg-white text-black/70`), and that
    // ground is often on a parent element rather than in the same class string:
    // measuring it against the panel would report every active-state label.
    expect(contrastViolations("text-black/70")).toEqual([]);
    expect(contrastViolations("text-black placeholder:text-black/45")).toEqual([]);

    // When the class string does declare a light ground we can measure it, and
    // `placeholder:text-black/45` on neutral-200 is 3.22:1, under the 4.5:1
    // body floor for placeholders.
    const [violation] = contrastViolations(
      "bg-neutral-200 placeholder:text-black/45",
    );
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastPlaceholderAlpha");
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(4.5);
    expect(violation.data.replacement).toBe("placeholder:text-black/60");
    expect(contrastViolations("bg-white text-black/70")).toEqual([]);
  });

  it("measures semantic hue text against the surface it sits on", () => {
    // Design.md §2 keeps colour for meaning: success is emerald, warning amber,
    // error rose. Those are text colours like any other, but no rule measured
    // them: the static tone rule only knows neutral steps, and the hex and
    // alpha rules need a hex or white/black. `text-rose-400/80` is 2.99:1 on
    // the hover surface, under the 3:1 floor for auxiliary text and icons.
    const [violation] = contrastViolations("text-rose-400/80 bg-surface-hover");
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastTextHue");
    expect(violation.data.background).toBe(tokens.SURFACE.hover);
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
    // The suggestion stays in the same hue family: replacing an error tone
    // with a neutral step would silence the finding and lose the meaning.
    expect(violation.data.replacement).toMatch(/^text-rose-/);
  });

  it("holds semantic hue placeholders to the body floor", () => {
    // 4.12:1 on the raised surface, under the 4.5:1 floor for placeholders.
    const [violation] = contrastViolations(
      "placeholder:text-rose-500 bg-surface-raised",
    );
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastPlaceholderHue");
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(4.5);
  });

  it("measures semantic hue text against the semantic wash it sits on", () => {
    // Design.md §2 pairs a low-saturation wash with semantic text
    // (`bg-amber-500/10 text-amber-500/50`), but backgroundFor only knew hex,
    // neutral, white/black and surface grounds: the hue wash fell back to the
    // darker panel, where amber-500/50 passes at 3.00:1 while it is 2.85:1 on
    // the wash it actually sits on.
    const [violation] = contrastViolations(
      "bg-amber-500/10 text-amber-500/50",
    );
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastTextHue");
    expect(violation.data.background).not.toBe(tokens.SURFACE.panel);
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
    // The suggestion stays in the same hue family so the warning keeps its
    // meaning after the fix.
    expect(violation.data.replacement).toMatch(/^text-amber-/);
  });

  it("keeps legible semantic hue text clean", () => {
    expect(contrastViolations("text-rose-400 bg-surface-raised")).toEqual([]);
    expect(contrastViolations("text-emerald-400")).toEqual([]);
    expect(contrastViolations("bg-amber-500/10 text-amber-300")).toEqual([]);
  });

  it("reads an important background as the ground it is", () => {
    // `!bg-white/[0.08]` paints the same wash as `bg-white/[0.08]`; Tailwind's
    // important modifier only changes specificity. Matching the raw token made
    // the bang look like a variant prefix, so the wash was never read as a
    // ground and the darker panel was assumed instead: #707070 passes there at
    // 3.62:1 while it is 2.90:1 on the wash it actually sits on.
    const [violation] = contrastViolations("!bg-white/[0.08] text-[#707070]");
    expect(violation).toBeDefined();
    expect(violation.messageId).toBe("contrastTextHex");
    expect(violation.data.background).not.toBe(tokens.SURFACE.panel);
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
  });

  it("pairs an important state background with its state text", () => {
    // The bang sits between the variant and the utility (`hover:!bg-white/10`),
    // so the variant no longer equalled the one the text declares and the state
    // ground was dropped. 19 `!bg-*` and 18 `!text-*` classes use this form.
    const [violation] = contrastViolations(
      "hover:!bg-white/[0.08] hover:text-[#707070]",
    );
    expect(violation).toBeDefined();
    expect(violation.data.background).not.toBe(tokens.SURFACE.panel);
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
  });

  it("reads a trailing important marker and keeps it in the report", () => {
    // Tailwind v4 allows `text-[#707070]!`. The finding still quotes the class
    // as written, because that is what the reader has to go and edit.
    const [violation] = contrastViolations(
      "bg-white/[0.08] text-[#707070]!",
    );
    expect(violation).toBeDefined();
    expect(violation.data.token).toBe("text-[#707070]!");
    expect(Number.parseFloat(violation.data.ratio)).toBeLessThan(3);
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
