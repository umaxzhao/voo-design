import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import BezierEasingEditor, {
  clampBezier,
  formatBezier,
  parseEasing,
} from "../../src/canvas/components/bezier_easing_editor.jsx";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
}));

describe("bezier easing", () => {
  it("reads named and custom easing, clamping the CSS-valid ranges", () => {
    expect(parseEasing("ease-in")).toEqual([0.42, 0, 1, 1]);
    expect(parseEasing("cubic-bezier(0.1, 1.4, 0.9, -0.3)")).toEqual([0.1, 1.4, 0.9, -0.3]);
    expect(clampBezier([-1, -3, 2, 4])).toEqual([0, -2, 1, 2]);
    expect(formatBezier([0.12345, 0, 1, 1])).toBe("cubic-bezier(0.123, 0, 1, 1)");
  });

  it("renders handles, numeric fields and presets", () => {
    const html = renderToStaticMarkup(
      <BezierEasingEditor value="cubic-bezier(0.1, 0.2, 0.9, 1)" onChange={() => {}} />,
    );
    expect(html).toContain('data-testid="bezier-easing-editor"');
    expect(html).toContain('data-testid="bezier-handle-1"');
    expect(html).toContain('data-testid="bezier-handle-2"');
    for (const field of ["x1", "y1", "x2", "y2"]) {
      expect(html).toContain(`data-testid="bezier-input-${field}"`);
    }
    expect(html).toContain("editor.motion.easing.hold");
  });
});

import { bezierKeyboardStep } from "../../src/canvas/components/bezier_easing_editor.jsx";

describe("bezier keyboard steps", () => {
  it("moves 0.01 normally and 0.1 with Shift on every axis", () => {
    expect(bezierKeyboardStep("ArrowRight")).toEqual([0.01, 0]);
    expect(bezierKeyboardStep("ArrowLeft")).toEqual([-0.01, 0]);
    expect(bezierKeyboardStep("ArrowUp")).toEqual([0, 0.01]);
    expect(bezierKeyboardStep("ArrowDown")).toEqual([0, -0.01]);
    expect(bezierKeyboardStep("ArrowRight", { shiftKey: true })).toEqual([0.1, 0]);
    expect(bezierKeyboardStep("ArrowDown", { shiftKey: true })).toEqual([0, -0.1]);
    expect(bezierKeyboardStep("Enter")).toBe(null);
  });
});
