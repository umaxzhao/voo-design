import { describe, expect, it, vi } from "vitest";
import { snapNodeBounds } from "../../src/canvas/editor/scene_snapping.js";
import { drawGapGuides } from "../../src/canvas/editor/chrome_stage_overlays.js";

const doc = {
  width: 1000, height: 800,
  nodes: [
    { id: "a", x: 100, y: 100, width: 100, height: 100 },
    { id: "b", x: 300, y: 100, width: 100, height: 100 },
  ],
};

describe("snap guides", () => {
  it("returns alignment guides while snapping", () => {
    const result = snapNodeBounds({
      doc, activeId: "moving", rect: { x: 104, y: 104, width: 50, height: 50 },
      zoom: 1, options: { enabled: true },
    });
    expect(result.guides.length).toBeGreaterThan(0);
    expect(result.guides.some((guide) => guide.type === "v" && guide.pos === 100)).toBe(true);
  });

  it("returns no guides when snapping is off", () => {
    const result = snapNodeBounds({
      doc, activeId: "moving", rect: { x: 104, y: 104, width: 50, height: 50 },
      zoom: 1, options: { enabled: false },
    });
    expect(result.guides).toEqual([]);
  });

  it("draws the numeric gap badge", () => {
    const fillText = vi.fn();
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, save() {}, restore() {},
      measureText: (text) => ({ width: String(text).length * 6 }),
      fillText,
      set fillStyle(_) {}, set strokeStyle(_) {}, set lineWidth(_) {},
      setLineDash() {}, set textAlign(_) {}, set textBaseline(_) {}, set font(_) {},
    };
    drawGapGuides(ctx, { type: "gap_h", x1: 100, x2: 180, y: 120, gap: 24 }, { zoom: 1, panX: 0, panY: 0 });
    expect(fillText).toHaveBeenCalledWith("24px", expect.any(Number), expect.any(Number));
  });
});
