// Dark-theme muted text must stay at WCAG AA on the popover/panel greys.
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import InfoHint from "../../src/canvas/components/info_hint.jsx";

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

// Popover/panel greys where neutral-400 is the fixed token.
const PANEL_SURFACES = ["#0e0e0e", "#171717", "#232323"];
// The lighter scrub-field background needs neutral-300 instead.
const FIELD_SURFACE = "#404040";

describe("dark surface text contrast", () => {
  it("neutral-400 meets AA where neutral-500 did not", () => {
    for (const bg of [...PANEL_SURFACES, FIELD_SURFACE]) {
      expect(contrast("#737373", bg), `neutral-500 on ${bg}`).toBeLessThan(4.5);
    }
    for (const bg of PANEL_SURFACES) {
      expect(contrast("#a3a3a3", bg), `neutral-400 on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("neutral-300 meets AA on the scrub-field background", () => {
    expect(contrast("#d4d4d4", FIELD_SURFACE)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the welcome brand button readable on its mint pill", () => {
    // Measured from the rendered button pixels: dominant background
    // rgb(178,255,214) = #B2FFD6 under black text.
    const ratio = contrast("#000000", "#B2FFD6");
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(ratio).toBeCloseTo(18.17, 1);
  });

  it("renders the info hint trigger with the AA colour", () => {
    const html = renderToStaticMarkup(<InfoHint text="Hint" label="?" />);
    const button = /<button[^>]*>/.exec(html)?.[0] ?? "";
    expect(button).toContain("text-neutral-400");
    expect(button).not.toContain("text-neutral-500");
  });
});
