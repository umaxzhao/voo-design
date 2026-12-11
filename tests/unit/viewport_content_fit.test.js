import { describe, expect, it } from "vitest";
import { createViewport } from "../../src/canvas/editor/editor_viewport.js";
import { createGroupNode, createRectNode } from "../../src/canvas/editor/scene_model.js";
import { artboardContentBounds } from "../../src/canvas/editor/content-bounds.js";
import { fitEditorPageCamera } from "../../src/canvas/components/editor_panel_layout.js";
import { ZOOM_MAX } from "../../src/canvas/editor/editor_constants.js";

const VIEWPORT_WIDTH = 1440;
const VIEWPORT_HEIGHT = 842;
const FIT_PADDING = 48;

function createStage(width = VIEWPORT_WIDTH, height = VIEWPORT_HEIGHT) {
  return {
    clientWidth: width,
    clientHeight: height,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
  };
}

function createViewportFor(doc, stage = createStage()) {
  return createViewport({
    stage,
    getDoc: () => doc,
    notify: () => {},
    requestRender: () => {},
  });
}

/**
 * A production-sized canvas: 4854 nodes in a 3000 x 3100 artwork area on a
 * much larger import envelope (12000 x 8290). The two 2px anchors pin the
 * content box exactly, so the expected fit is easy to state.
 */
function createLargeCanvasDocument() {
  const nodes = [];
  for (let i = 0; i < 4852; i++) {
    const column = i % 100;
    const row = Math.floor(i / 100);
    nodes.push(
      createRectNode({
        x: 1000 + column * 29.5,
        y: 500 + row * 60,
        width: 20,
        height: 20,
      }),
    );
  }
  nodes.push(createRectNode({ x: 1000, y: 500, width: 2, height: 2 }));
  nodes.push(createRectNode({ x: 3998, y: 3598, width: 2, height: 2 }));
  return { isCanvasRoot: true, width: 12000, height: 8290, nodes };
}

function screenRect(bounds, viewport) {
  return {
    x: bounds.x * viewport.zoom + viewport.panX,
    y: bounds.y * viewport.zoom + viewport.panY,
    width: bounds.width * viewport.zoom,
    height: bounds.height * viewport.zoom,
  };
}

const LARGE_CONTENT = { x: 1000, y: 500, width: 3000, height: 3100 };

describe("zoom to fit frames the artwork, not the import envelope", () => {
  it("fits a large canvas document with uniform padding instead of the page box", () => {
    const doc = createLargeCanvasDocument();
    const viewport = createViewportFor(doc);
    viewport.zoomToFit();
    const camera = viewport.getViewport();
    viewport.dispose();

    // The height is the limiting axis: 3100 * zoom + 2 * 48 = 842.
    const expectedZoom = (VIEWPORT_HEIGHT - FIT_PADDING * 2) / LARGE_CONTENT.height;
    expect(camera.zoom).toBeCloseTo(expectedZoom, 10);
    // The old page-based fit landed at 9%; content fills at ~24%.
    expect(camera.zoom).toBeGreaterThan(0.2);

    const rect = screenRect(LARGE_CONTENT, camera);
    expect(rect.y).toBeCloseTo(FIT_PADDING, 6);
    expect(rect.y + rect.height).toBeCloseTo(VIEWPORT_HEIGHT - FIT_PADDING, 6);
    expect(rect.x).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
    expect(rect.x + rect.width).toBeLessThanOrEqual(VIEWPORT_WIDTH - FIT_PADDING + 1e-6);
    // The artwork fills the viewport on the limiting axis, not a small centre patch.
    expect(rect.height).toBeCloseTo(VIEWPORT_HEIGHT - FIT_PADDING * 2, 6);
  });

  it("ignores hidden nodes, hidden groups and empty nodes when measuring content", () => {
    const baseline = createLargeCanvasDocument();
    const noisy = createLargeCanvasDocument();

    const hidden = createRectNode({ x: 11000, y: 8000, width: 500, height: 500 });
    hidden.visible = false;
    const hiddenGroup = createGroupNode({ x: -3000, y: -3000, width: 900, height: 900 });
    hiddenGroup.visible = false;
    const childOfHidden = createRectNode({
      x: -3000,
      y: -3000,
      width: 900,
      height: 900,
    });
    childOfHidden.parentId = hiddenGroup.id;
    const empty = createRectNode({ x: -4000, y: -4000, width: 0, height: 0 });

    noisy.nodes.push(hidden, hiddenGroup, childOfHidden, empty);

    const baselineViewport = createViewportFor(baseline);
    baselineViewport.zoomToFit();
    const baselineCamera = baselineViewport.getViewport();
    baselineViewport.dispose();

    const noisyViewport = createViewportFor(noisy);
    noisyViewport.zoomToFit();
    const noisyCamera = noisyViewport.getViewport();
    noisyViewport.dispose();

    expect(noisyCamera.zoom).toBeCloseTo(baselineCamera.zoom, 10);
    expect(noisyCamera.panX).toBeCloseTo(baselineCamera.panX, 10);
    expect(noisyCamera.panY).toBeCloseTo(baselineCamera.panY, 10);
  });

  it("includes visible artwork parked outside the page rectangle", () => {
    const doc = {
      isCanvasRoot: true,
      width: 1000,
      height: 1000,
      nodes: [
        createRectNode({ x: 0, y: 0, width: 100, height: 100 }),
        createRectNode({ x: 1500, y: 0, width: 100, height: 100 }),
      ],
    };
    const viewport = createViewportFor(doc, createStage(1000, 800));
    viewport.zoomToFit();
    const camera = viewport.getViewport();
    viewport.dispose();

    // Content spans 1600px, wider than the page: the fit must zoom out to
    // keep the off-page node on screen rather than clipping it at the page edge.
    expect(camera.zoom).toBeCloseTo((1000 - FIT_PADDING * 2) / 1600, 10);
    expect(1500 * camera.zoom + camera.panX).toBeLessThanOrEqual(
      1000 - FIT_PADDING + 1e-6,
    );
    expect(1500 * camera.zoom + camera.panX).toBeGreaterThan(0);
  });

  it("falls back to the page when the canvas has no visible content", () => {
    const doc = { isCanvasRoot: true, width: 800, height: 600, nodes: [] };
    const viewport = createViewportFor(doc, createStage(1000, 800));
    viewport.zoomToFit();
    const camera = viewport.getViewport();
    viewport.dispose();

    expect(camera.zoom).toBe(1);
    expect(camera.panX).toBe(100);
    expect(camera.panY).toBe(100);
  });

  it("zooms small canvas content in, clamped to the maximum zoom", () => {
    const doc = {
      isCanvasRoot: true,
      width: 4000,
      height: 4000,
      nodes: [createRectNode({ x: 10, y: 10, width: 10, height: 10 })],
    };
    const viewport = createViewportFor(doc, createStage(1000, 800));
    viewport.zoomToFit();
    const camera = viewport.getViewport();
    viewport.dispose();

    expect(camera.zoom).toBe(ZOOM_MAX);
  });

  it("keeps framing the crop rect when the document is cropped", () => {
    const doc = {
      isCanvasRoot: true,
      width: 4000,
      height: 4000,
      crop: { x: 100, y: 50, width: 400, height: 300 },
      nodes: [createRectNode({ x: 0, y: 0, width: 4000, height: 4000 })],
    };
    const viewport = createViewportFor(doc, createStage(1000, 800));
    viewport.zoomToFit();
    const camera = viewport.getViewport();
    viewport.dispose();

    expect(camera.zoom).toBe(1);
    expect(camera.panX).toBe(200);
    expect(camera.panY).toBe(200);
  });

  it("measures the artboard row by content, offset by each layout position", () => {
    const large = createLargeCanvasDocument();
    const small = {
      isCanvasRoot: true,
      width: 5000,
      height: 5000,
      nodes: [createRectNode({ x: 100, y: 100, width: 200, height: 200 })],
    };
    const layouts = [
      { nodeId: "large", x: 0, y: 0, width: 12000, height: 8290 },
      { nodeId: "small", x: 13000, y: 0, width: 5000, height: 5000 },
    ];
    const docs = { large, small };

    const box = artboardContentBounds(layouts, (id) => docs[id] ?? null);
    expect(box).toEqual({
      x: 1000,
      y: 100,
      width: 12300,
      height: 3500,
    });

    // A page that has not opened yet keeps its layout box.
    const pending = artboardContentBounds(layouts, (id) => (id === "large" ? large : null));
    expect(pending).toEqual({
      x: 1000,
      y: 0,
      width: 17000,
      height: 5000,
    });

    // The shared-camera fit frames that box inside the stage with padding.
    const camera = fitEditorPageCamera({
      stageWidth: 1440,
      stageHeight: 842,
      layout: box,
      insets: {},
    });
    expect(box.width * camera.zoom).toBeCloseTo(1440 - 96, 6);
    expect(box.x * camera.zoom + camera.panX).toBeCloseTo(48, 6);
    expect(box.y * camera.zoom + camera.panY).toBeGreaterThanOrEqual(48 - 1e-6);
    expect((box.y + box.height) * camera.zoom + camera.panY).toBeLessThanOrEqual(842 - 48 + 1e-6);
  });
});
