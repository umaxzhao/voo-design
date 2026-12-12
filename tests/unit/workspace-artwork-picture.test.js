import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createArtworkPicture } from "../../src/canvas/editor/workspace-artwork-picture.js";

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("window", { devicePixelRatio: 1 }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function fixture() {
  const surfaces = [];
  const context = () => ({ save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn() });
  const ownerDocument = { createElement() {
    const ctx = context(), element = { width: 0, height: 0, ownerDocument, getContext: () => ctx };
    surfaces.push(element); return element;
  } };
  const ctx = context();
  const canvas = { width: 1000, height: 800, dataset: {}, ownerDocument, getContext: () => ctx };
  let stamp = {};
  const engine = { getDocument: () => ({ nodes: Array.from({ length: 600 }, (_, i) => ({ id: String(i) })) }),
    getArtworkStamp: () => stamp, renderLayerPass: vi.fn((target, ids, surface) => {
      target.width = Math.round(surface.stageWidth * window.devicePixelRatio);
      target.height = Math.round(surface.stageHeight * window.devicePixelRatio);
    }) };
  const surface = { stageWidth: 1000, stageHeight: 800, viewport: { zoom: 1, panX: 100, panY: 60 } };
  return { canvas, ctx, engine, surface, surfaces, invalidate: () => { stamp = {}; } };
}

describe("bounded workspace zoom pictures", () => {
  it.each([1.04, .96])("zooms a small authored Frame as one picture at %s without caching each edit", zoom => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    const nodes = [{ kind: "group", id: "frame", isFrame: true },
      { id: "label", kind: "text", parentId: "frame" }, { id: "line", kind: "rect", parentId: "frame" }];
    f.engine.getDocument = () => ({ isCanvasRoot: true, nodes });
    picture.paint(f.surface);
    f.invalidate(); picture.paint(f.surface);
    vi.advanceTimersByTime(200);
    expect(f.surfaces).toHaveLength(0);
    const at = z => ({ ...f.surface, viewport: { zoom: z, panX: 500 - 400 * z, panY: 340 - 280 * z } });
    picture.paint(at(zoom));
    expect(f.canvas.dataset.artworkState).toBe("preview");
    const source = f.ctx.drawImage.mock.lastCall[0];
    const count = f.engine.renderLayerPass.mock.calls.length;
    for (const z of [zoom ** 2, zoom, 1]) {
      picture.paint(at(z));
      expect(f.ctx.drawImage.mock.lastCall[0]).toBe(source);
      expect(f.ctx.setTransform.mock.lastCall[0]).toBeCloseTo(z);
    }
    expect(f.engine.renderLayerPass).toHaveBeenCalledTimes(count);
    vi.advanceTimersByTime(180);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    expect(f.engine.renderLayerPass).toHaveBeenLastCalledWith(f.canvas, ["frame", "label", "line"], at(1));
    expect(source.width).toBe(0);
    picture.dispose();
  });

  it("keeps uncovered, invalidated or live Frame content exact and flushes readback", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    f.engine.getDocument = () => ({ nodes: [{ id: "frame", isFrame: true }, { id: "text", parentId: "frame", kind: "text" }] });
    const at = (zoom, panX = 100) => ({ ...f.surface, viewport: { ...f.surface.viewport, zoom, panX } });
    picture.paint(f.surface);
    picture.paint(at(1.1));
    expect(f.canvas.dataset.artworkState).toBe("preview");
    picture.paint(at(1.1), true);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    picture.paint(at(1.2, 900));
    expect(f.canvas.dataset.artworkState).toBe("exact");
    f.invalidate();
    picture.paint(at(1.3, 900));
    expect(f.canvas.dataset.artworkState).toBe("exact");
    f.engine.getArtworkStamp = () => null;
    picture.paint(at(1.4, 900));
    expect(f.canvas.dataset.artworkState).toBe("exact");
    picture.dispose();
  });

  it("keeps one source when shrinking a complete clipped Frame beyond the overscan margin", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    const nodes = [{ kind: "group", isFrame: true, clipContent: true, id: "frame", x: 0, y: 0, width: 600, height: 400 },
      { kind: "text", id: "name", parentId: "frame" }];
    f.engine.getDocument = () => ({ isCanvasRoot: true, nodes });
    picture.paint(f.surface);
    picture.paint({ ...f.surface, viewport: { zoom: .55, panX: 300, panY: 200 } });
    expect(f.canvas.dataset.artworkState).toBe("preview");
    expect(f.engine.renderLayerPass).toHaveBeenCalledTimes(1);
    expect(f.surfaces[0].width).toBe(1000);
    picture.dispose();
  });

  it("matches a resized backing store during zoom and rejects a picture from another display scale", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    picture.paint(f.surface);
    const resized = { ...f.surface, stageWidth: 1001, viewport: { ...f.surface.viewport, zoom: 1.1 } };
    picture.paint(resized);
    expect(f.canvas.dataset.artworkState).toBe("preview");
    expect(f.canvas.width).toBe(1001);
    window.devicePixelRatio = 1.5;
    picture.paint(resized);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    expect(f.canvas.width).toBe(1502);
    picture.dispose();
  });

  it("defers font-only invalidation until zoom settles but never hides a bitmap change", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    let stamp = { doc: {}, resources: [{}], font: 0 };
    f.engine.getArtworkStamp = () => stamp;
    const at = zoom => ({ ...f.surface, viewport: { ...f.surface.viewport, zoom } });
    picture.paint(f.surface);
    picture.paint(at(1.1));
    stamp = { ...stamp, font: 1 };
    picture.paint(at(1.1));
    picture.paint(at(1.2));
    expect(f.canvas.dataset.artworkState).toBe("preview");
    expect(f.engine.renderLayerPass).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(180);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    expect(f.engine.renderLayerPass).toHaveBeenCalledTimes(2);
    picture.paint(at(1.3));
    stamp = { ...stamp, resources: [{}], font: 2 };
    picture.paint(at(1.4));
    expect(f.canvas.dataset.artworkState).toBe("exact");
    picture.dispose();
  });

  it("reuses covered motion, debounces refinement, and paints the latest exact viewport", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    picture.paint(f.surface);
    vi.advanceTimersByTime(176);
    expect(f.canvas.dataset.artworkWarm).toBe("true");
    const paints = f.engine.renderLayerPass.mock.calls.length;
    const next = { ...f.surface, viewport: { zoom: 1.1, panX: 110, panY: 66 } };
    picture.paint(next);
    expect(f.canvas.dataset.artworkState).toBe("preview");
    expect(f.engine.renderLayerPass).toHaveBeenCalledTimes(paints);
    expect(f.ctx.setTransform).toHaveBeenLastCalledWith(1.1, 0, 0, 1.1, -176, -176.00000000000003);
    vi.advanceTimersByTime(100);
    const latest = { ...next, viewport: { ...next.viewport, zoom: 1.12 } };
    picture.paint(latest);
    vi.advanceTimersByTime(100);
    expect(f.canvas.dataset.artworkState).toBe("preview");
    vi.advanceTimersByTime(76);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    expect(f.engine.renderLayerPass).toHaveBeenLastCalledWith(f.canvas, expect.any(Array), latest);
    picture.dispose();
  });

  it("never reuses uncovered pixels, changed assets or a resized surface", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    picture.paint(f.surface); vi.advanceTimersByTime(176);
    picture.paint({ ...f.surface, viewport: { ...f.surface.viewport, zoom: .2 } });
    expect(f.canvas.dataset.artworkState).toBe("exact");
    f.invalidate(); picture.paint(f.surface);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    picture.paint({ ...f.surface, stageWidth: 1100 });
    expect(f.canvas.width).toBe(1100);
    picture.dispose();
  });

  it("flushes readback synchronously and releases timers and picture allocations", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    picture.paint(f.surface); vi.advanceTimersByTime(176);
    const next = { ...f.surface, viewport: { ...f.surface.viewport, zoom: 1.04 } };
    picture.paint(next); picture.paint(next, true);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    const count = f.engine.renderLayerPass.mock.calls.length;
    picture.dispose(); vi.runAllTimers(); picture.paint(next);
    expect(f.engine.renderLayerPass).toHaveBeenCalledTimes(count);
    expect(f.surfaces.every(canvas => canvas.width === 0 && canvas.height === 0)).toBe(true);
  });

  it("skips disposable zero-margin copies during continuous content updates", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    picture.paint(f.surface);
    expect(f.surfaces).toHaveLength(1);

    f.invalidate(); picture.paint(f.surface);
    f.invalidate(); picture.paint(f.surface);
    expect(f.surfaces).toHaveLength(1);
    expect(f.canvas.dataset.artworkState).toBe("exact");

    vi.advanceTimersByTime(176);
    expect(f.surfaces).toHaveLength(2);
    expect(f.canvas.dataset.artworkWarm).toBe("true");

    // Once quiet warming completed, an isolated edit retains the original
    // zero-margin preview behavior for a subsequent camera move.
    f.invalidate(); picture.paint(f.surface);
    expect(f.surfaces).toHaveLength(3);
    picture.dispose();
  });

  it("does not allocate a second oversized canvas beyond its memory budget", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    picture.paint({ ...f.surface, stageWidth: 5000, stageHeight: 5000 });
    vi.runAllTimers();
    expect(f.surfaces).toHaveLength(0);
    expect(f.canvas.dataset.artworkState).toBe("exact");
    picture.dispose();
  });

  it("retains motion previews at fractional device scales without resampling exact pixels", () => {
    window.devicePixelRatio = 1.25;
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    f.surface.stageWidth = 1001;
    picture.paint(f.surface); vi.advanceTimersByTime(176);
    picture.paint({ ...f.surface, viewport: { ...f.surface.viewport, zoom: 1.04 } });
    expect(f.canvas.dataset.artworkState).toBe("preview");
    picture.dispose();
  });

  it("lets a new gesture cancel an elapsed quiet timer before its exact frame", () => {
    const f = fixture(), picture = createArtworkPicture(f.canvas, f.engine);
    picture.paint(f.surface); vi.advanceTimersByTime(176);
    const count = f.engine.renderLayerPass.mock.calls.length;
    picture.paint({ ...f.surface, viewport: { ...f.surface.viewport, zoom: 1.04 } });
    vi.advanceTimersByTime(160);
    picture.paint({ ...f.surface, viewport: { ...f.surface.viewport, zoom: 1.08 } });
    vi.advanceTimersByTime(16);
    expect(f.engine.renderLayerPass).toHaveBeenCalledTimes(count);
    expect(f.canvas.dataset.artworkState).toBe("preview");
    picture.dispose();
  });
});
