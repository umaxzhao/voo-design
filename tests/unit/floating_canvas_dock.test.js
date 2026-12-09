import { describe, expect, it } from "vitest";
import { clampDockWidth, dockWidthFor } from "../../src/content/floating_canvas.js";

describe("in-page docked editor width", () => {
  it("caps the editor at 900px on wide screens", () => {
    expect(dockWidthFor(1920)).toBe(900);
    expect(dockWidthFor(2560)).toBe(900);
  });

  it("uses 55% of the viewport on medium screens", () => {
    expect(dockWidthFor(1440)).toBe(792);
    expect(dockWidthFor(1200)).toBe(660);
  });

  it("keeps the chat page usable on the smallest dockable screen", () => {
    expect(dockWidthFor(900)).toBe(495);
    expect(dockWidthFor(900)).toBeLessThan(900);
  });

  it("clamps a dragged width to the editor and page limits", () => {
    expect(clampDockWidth(600, 1920)).toBe(600);
    expect(clampDockWidth(2000, 1920)).toBe(1400);
    expect(clampDockWidth(100, 1920)).toBe(420);
    expect(clampDockWidth(1000, 900)).toBe(580);
  });
});
