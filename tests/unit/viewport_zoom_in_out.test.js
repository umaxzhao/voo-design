import { describe, expect, it } from "vitest";
import { createViewport } from "../../src/canvas/editor/editor_viewport.js";
import { ZOOM_STEP } from "../../src/canvas/editor/editor_constants.js";

function stage(width = 1000, height = 800) {
  return {
    clientWidth: width,
    clientHeight: height,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
  };
}

function viewport() {
  return createViewport({
    stage: stage(),
    getDoc: () => ({ width: 800, height: 600, nodes: [] }),
    notify: () => {},
    requestRender: () => {},
  });
}

/**
 * View > Zoom In / Zoom Out in the native menu reach the engine through
 * `engine.zoomIn()` / `engine.zoomOut()`. The engine forwards to the viewport,
 * so the viewport must expose them: without the pair the menu entries and
 * Cmd/Ctrl+Plus/Minus silently do nothing.
 */
describe("viewport zoom in / zoom out", () => {
  it("exposes zoomIn and zoomOut", () => {
    const vp = viewport();
    expect(typeof vp.zoomIn).toBe("function");
    expect(typeof vp.zoomOut).toBe("function");
  });

  it("steps the zoom by ZOOM_STEP around the stage centre", () => {
    const vp = viewport();
    vp.zoomIn();
    expect(vp.getZoom()).toBeCloseTo(ZOOM_STEP, 6);
    vp.zoomOut();
    expect(vp.getZoom()).toBeCloseTo(1, 6);
  });

  it("keeps the stage centre fixed while stepping", () => {
    const vp = viewport();
    vp.setViewport({ zoom: 1, panX: 40, panY: -20 });
    const centre = vp.toDocPoint(500, 400);
    vp.zoomIn();
    const after = vp.toDocPoint(500, 400);
    expect(after.x).toBeCloseTo(centre.x, 6);
    expect(after.y).toBeCloseTo(centre.y, 6);
  });
});
