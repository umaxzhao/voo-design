import { expect, it } from "vitest";
import { figmaRootBounds } from "../../../src/canvas/figma/figma-node-transform.js";

const root = (matrix, w, h) => ({ matrix, w, h, raw: { transform: {} } });

it("bounds rotated corners in document space", () => {
  const roots = Array.from({ length: 50 }, (_, i) => root(
    [1 + (i % 3) * 0.1, 0.2, -0.1, 1 - (i % 4) * 0.05, i * 3.5, -i * 1.25], 10 + i, 20 - (i % 7)));
  expect(figmaRootBounds(roots)).toEqual({ minX: -2, minY: -61.25, maxX: 236.4, maxY: 22 });
});

it("handles a page with tens of thousands of top-level layers", () => {
  const roots = Array.from({ length: 60000 }, (_, i) => root([1, 0, 0, 1, i, i * 2], 8, 8));
  expect(figmaRootBounds(roots)).toEqual({ minX: 0, minY: 0, maxX: 60007, maxY: 120006 });
});
