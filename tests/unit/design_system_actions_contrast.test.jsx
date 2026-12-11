// Design-system action buttons keep WCAG AA text contrast on the system's own
// primary colour: the confirm/Use pair is the remaining axe finding from
// docs/accessibility-dialog-coverage.md.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

import DesignSystemActions from "../../src/canvas/components/design_system_actions.jsx";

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

// Anthropic preset: white action text on #D97757 measures 3.12:1.
const ANTHROPIC = { primary: "#D97757", primaryText: "#FFFFFF", surfaceMuted: "#F0EEE6", text: "#141413" };

const props = {
  system: { builtIn: false },
  name: "Probe",
  canUse: true,
  renaming: false,
  confirmingDelete: true,
  onUse: () => {},
  onDuplicate: () => {},
  onRenameToggle: () => {},
  onRename: () => {},
  onDeleteToggle: () => {},
  onDelete: () => {},
  boardColors: ANTHROPIC,
};

describe("DesignSystemActions contrast", () => {
  it("keeps every inline-coloured action button at AA", () => {
    const html = renderToStaticMarkup(<DesignSystemActions {...props} />);
    const styled = [...html.matchAll(/style="([^"]+)"/g)]
      .map((match) => match[1])
      .map((style) => ({
        style,
        background: /background-color:(#[0-9a-fA-F]{6})/.exec(style)?.[1],
        color: /(?:^|;)color:(#[0-9a-fA-F]{6})/.exec(style)?.[1],
      }))
      .filter((entry) => entry.background && entry.color);
    expect(styled.length).toBeGreaterThan(0);
    for (const { style, background, color } of styled) {
      expect(contrast(color, background), `${color} on ${background} (${style})`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
