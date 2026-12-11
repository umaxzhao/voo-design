// Muted picker labels must stay readable on the dark popover (WCAG AA).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { SwatchGrid } from "../../src/canvas/color_picker/SwatchGrid.jsx";
import { PICKER_LABEL_COLOR, PICKER_LABEL_CLASS, PICKER_POPOVER_BG } from "../../src/canvas/color_picker/picker_label.js";

const channel = (value) => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("picker label contrast", () => {
  it("meets AA on the popover background", () => {
    expect(contrast(PICKER_LABEL_COLOR, PICKER_POPOVER_BG)).toBeGreaterThanOrEqual(4.5);
    // The previous neutral-500 value was below AA.
    expect(contrast("#737373", PICKER_POPOVER_BG)).toBeLessThan(4.5);
  });

  it("uses the accessible class for the preset label", () => {
    const html = renderToStaticMarkup(<SwatchGrid onSelectColor={() => {}} />);
    expect(PICKER_LABEL_CLASS).toContain("text-neutral-400");
    expect(html).toContain("text-neutral-400");
    expect(html).not.toContain("text-neutral-500");
  });
});
