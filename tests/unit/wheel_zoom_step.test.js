import { describe, expect, it } from "vitest";
import { createViewport } from "../../src/canvas/editor/editor_viewport.js";
import {
  WHEEL_ZOOM_STEP,
  ZOOM_MAX,
  ZOOM_MIN,
  wheelZoomFactor,
} from "../../src/canvas/editor/editor_constants.js";

function createStage() {
  return {
    clientWidth: 1200,
    clientHeight: 800,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
  };
}

function createViewportFor() {
  return createViewport({
    stage: createStage(),
    getDoc: () => ({ width: 800, height: 600, nodes: [] }),
    notify: () => {},
    requestRender: () => {},
  });
}

function wheelEvents(viewport, count, deltaY) {
  for (let i = 0; i < count; i++) {
    viewport.zoomAt(wheelZoomFactor(deltaY), { x: 600, y: 400 });
  }
}

describe("Ctrl/wheel zoom step matches Figma", () => {
  it("takes 100% to about 20% in 16 zoom-out events", () => {
    const viewport = createViewportFor();
    wheelEvents(viewport, 16, 20);
    expect(viewport.getZoom()).toBeCloseTo(0.2, 2);
    viewport.dispose();
  });

  it("does not depend on the raw wheel delta of the device", () => {
    expect(wheelZoomFactor(1)).toBe(WHEEL_ZOOM_STEP);
    expect(wheelZoomFactor(20)).toBe(WHEEL_ZOOM_STEP);
    expect(wheelZoomFactor(120)).toBe(WHEEL_ZOOM_STEP);
    expect(wheelZoomFactor(-20)).toBeCloseTo(1 / WHEEL_ZOOM_STEP, 12);
    expect(wheelZoomFactor(0)).toBe(1);
  });

  it("is symmetric: 16 events in then 16 events out return to 100%", () => {
    const viewport = createViewportFor();
    wheelEvents(viewport, 16, -20);
    expect(viewport.getZoom()).toBeCloseTo((1 / WHEEL_ZOOM_STEP) ** 16, 6);
    wheelEvents(viewport, 16, 20);
    expect(viewport.getZoom()).toBeCloseTo(1, 6);
    viewport.dispose();
  });

  it("clamps at the minimum and maximum zoom", () => {
    const viewport = createViewportFor();
    wheelEvents(viewport, 500, 20);
    expect(viewport.getZoom()).toBe(ZOOM_MIN);
    wheelEvents(viewport, 500, -20);
    expect(viewport.getZoom()).toBe(ZOOM_MAX);
    viewport.dispose();
  });
});
