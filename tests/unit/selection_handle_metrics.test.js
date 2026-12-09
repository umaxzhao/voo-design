import { describe, expect, it } from "vitest";
import {
  MIN_HANDLE_SPAN,
  selectionHandleSpan,
  selectionHandlesVisible,
} from "../../src/canvas/editor/selection_handle_metrics.js";

const square = (span) => [
  { x: 0, y: 0 },
  { x: span, y: 0 },
  { x: span, y: span },
  { x: 0, y: span },
];

describe("selection handle span", () => {
  it("uses one 36px threshold for paint and hit testing", () => {
    expect(MIN_HANDLE_SPAN).toBe(36);
    for (const span of [10, 35, 35.9]) {
      expect(selectionHandleSpan(square(span))).toBe(span);
      expect(selectionHandlesVisible(square(span))).toBe(false);
    }
    for (const span of [36, 36.1, 80]) {
      expect(selectionHandlesVisible(square(span))).toBe(true);
    }
  });

  it("takes the larger axis for long thin objects", () => {
    expect(selectionHandleSpan([{ x: 0, y: 0 }, { x: 200, y: 12 }])).toBe(200);
  });

  it("keeps unmeasurable sets non-blocking", () => {
    expect(selectionHandleSpan([])).toBe(Infinity);
    expect(selectionHandlesVisible([])).toBe(true);
    expect(Number.isNaN(selectionHandleSpan([{ x: NaN, y: 0 }, { x: 10, y: 10 }]))).toBe(true);
    expect(selectionHandlesVisible([{ x: NaN, y: 0 }, { x: 10, y: 10 }])).toBe(true);
  });
});
