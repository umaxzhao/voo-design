import { describe, it, expect } from "vitest";
import { cursorForHandle } from "../../src/canvas/editor/scene_geometry_anchors.js";
import { rotationCursorForHandle, visualHandle } from "../../src/canvas/editor/editor-cursors.js";
import { pixelTransformTarget, rotationCornerAt } from "../../src/canvas/editor/transform-cursor-hit.js";

function degrees(cursor) {
  return Number(decodeURIComponent(cursor).match(/rotate\((\d+) 12 12\)/)[1]);
}

describe("editor transform cursors", () => {
  it.each([["nw", 270, 45], ["ne", 0, 135], ["se", 90, 45], ["sw", 180, 135]])(
    "keeps the %s rotation arc and resize axis aligned with a turned Frame", (handle, base, axis) => {
      for (const angle of [-137, -33, 0, 42, 90, 179]) {
        const resize = cursorForHandle(handle, angle), rotate = rotationCursorForHandle(handle, angle);
        expect(degrees(resize)).toBe((axis + angle + 180) % 180);
        expect(degrees(rotate)).toBe((base + angle + 360) % 360);
        for (const cursor of [resize, rotate]) {
          expect(decodeURIComponent(cursor)).toContain('width="24" height="24"');
          expect(cursor).toMatch(/12 12, /);
        }
      }
    });
  it("keeps the top grip tangent and maps reflected corners to their visible positions", () => {
    expect(degrees(rotationCursorForHandle("n", 42))).toBe(357);
    expect(visualHandle("ne", { flipH: true })).toBe("nw");
    expect(visualHandle("nw", { flipH: true, flipV: true })).toBe("se");
    expect(visualHandle("ne", { kind: "image", flipH: true })).toBe("ne");
    expect(cursorForHandle("e")).toMatch(/ew-resize$/);
    expect(cursorForHandle("s")).toMatch(/ns-resize$/);
  });
  it("prefers the physically closest corner where rotation bands overlap", () => {
    const corners = [{ handle: "ne", x: 3, y: 0 }, { handle: "nw", x: 0, y: 0 }];
    expect(rotationCornerAt(corners, { x: -2, y: -12 }, 6, 30)).toBe("nw");
  });
  it("resolves pixel selection transform handles in rotated local coordinates", () => {
    const transform = { rect: { x: 0, y: 0, width: 100, height: 50 }, rotation: Math.PI / 2 };
    expect(pixelTransformTarget(transform, { x: 75, y: 75 }, 1)).toEqual({ action: "resize", handle: "ne" });
    expect(pixelTransformTarget(transform, { x: 85, y: 85 }, 1)).toEqual({ action: "rotate", handle: "ne" });
  });
});
