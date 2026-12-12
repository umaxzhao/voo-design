import { expect, it } from "vitest";
import { attachFreeCanvasArtwork, freeCanvasSurface } from "../../src/canvas/editor/workspace-free-artwork.js";
import { vi } from "vitest";

it("keeps a fixed raster origin and backing size across fractional zoom steps", () => {
  const workspace = { left: 2, top: 2, right: 1561, bottom: 902 };
  for (const x of [44, 44.2523, 43.99, 44]) {
    const surface = freeCanvasSurface({ left: x, top: x }, workspace, x / 44);
    expect(x + surface.left).toBeCloseTo(2, 6);
    expect(x + surface.top).toBeCloseTo(2, 6);
    expect([surface.stageWidth, surface.stageHeight]).toEqual([1559, 900]);
  }
});

it("presents the latest zoom before a camera update inside rAF can reach the screen", async () => {
  let listener, zoom = 1, pageX = 0;
  const paints = [];
  const workspace = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600 }) };
  const stage = { closest: () => workspace, insertBefore() {}, getBoundingClientRect: () => ({ left: pageX, top: 0 }) };
  const canvas = { parentElement: stage, style: {}, dataset: {}, getContext: () => ({}),
    ownerDocument: { createElement: () => ({ style: {}, setAttribute() {}, remove() {} }) } };
  const engine = { getDocument: () => ({ nodes: [] }), subscribeRender: () => () => {},
    renderLayerPass: (_, ids, surface) => paints.push(surface) };
  const store = { getState: () => ({ editorCamera: { zoom } }), subscribe(fn) { listener = fn; return () => {}; } };
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  let connection;
  try {
    connection = attachFreeCanvasArtwork({ canvas, engine, store, paintArtwork: true });
    for (const next of [1.1, 0.9, 1]) {
      const previous = store.getState();
      zoom = next;
      listener(store.getState(), previous);
      pageX = 300 * (1 - zoom);
      await Promise.resolve();
      expect(pageX + 300 * paints.at(-1).viewport.zoom).toBeCloseTo(300, 6);
    }
  } finally { connection?.dispose(); vi.unstubAllGlobals(); }
});

it.each([1, 0.25, 3])("keeps signed world points at the same screen position at zoom %s", zoom => {
  const page = { left: 680.4, top: 410.6 };
  const workspace = { left: 6, top: 46, right: 1446, bottom: 1046 };
  const surface = freeCanvasSurface(page, workspace, zoom);
  const point = { x: -200, y: -150 };
  expect(page.left + surface.left + surface.viewport.panX + point.x * zoom).toBeCloseTo(page.left + point.x * zoom);
  expect(page.top + surface.top + surface.viewport.panY + point.y * zoom).toBeCloseTo(page.top + point.y * zoom);
  expect(page.left + surface.left).toBeLessThanOrEqual(workspace.left);
  expect(page.left + surface.left + surface.stageWidth).toBeGreaterThanOrEqual(workspace.right);
  expect(page.top + surface.top).toBeLessThanOrEqual(workspace.top);
  expect(page.top + surface.top + surface.stageHeight).toBeGreaterThanOrEqual(workspace.bottom);
});

it("bounds raster allocation by the viewport even with distant content", () => {
  const workspace = { left: 0, top: 0, right: 1200, bottom: 800 };
  const surface = freeCanvasSurface({ left: -10000000, top: 10000000 }, workspace, 1);
  expect([surface.stageWidth, surface.stageHeight]).toEqual([1200, 800]);
});
