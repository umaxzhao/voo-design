import { afterEach, describe, expect, it, vi } from "vitest";
import { drawInnerShadowOverlay } from "../../src/canvas/editor/node_effects.js";

afterEach(() => vi.unstubAllGlobals());

/**
 * Pure Node fake canvas: no DOM, no pixels. Every offscreen read is recorded so
 * a test can prove when a silhouette is read back once and when it is read
 * again because the cache entry is no longer valid.
 */
function fixture({ width = 20, height = 20, alpha = 255 } = {}) {
  const stats = { reads: [], draws: [], paints: 0 };
  const makeContext = () => {
    const context = {
      _alpha: alpha,
      globalAlpha: 1,
      globalCompositeOperation: "source-over",
      save() {},
      restore() {},
      translate() {},
      scale() {},
      getImageData(x, y, w, h) {
        stats.reads.push([w, h]);
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 3; i < data.length; i += 4) data[i] = context._alpha;
        return { data };
      },
      createImageData(w, h) {
        return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
      },
      putImageData() {},
      drawImage(image, ...args) {
        stats.draws.push(args);
      },
    };
    return context;
  };
  vi.stubGlobal("document", {
    createElement: () => ({ width: 0, height: 0, getContext: makeContext }),
  });
  const node = { kind: "path", visible: true, width, height, x: 0, y: 0, fill: "#ffffff" };
  const effect = { enabled: true, color: "#000000", opacity: 100, offsetX: 2, offsetY: 1, blur: 0 };
  const paint = vi.fn((context) => {
    stats.paints += 1;
    context._alpha = alpha;
  });
  const ctx = makeContext();
  const render = (value = node, fx = effect, generation = undefined, target = ctx) =>
    drawInnerShadowOverlay(target, value, fx, paint, generation);
  return { node, effect, stats, paint, ctx, render, makeContext };
}

describe("inner shadow raster cache", () => {
  it("reads the silhouette once per node when two inner shadows alternate", () => {
    const f = fixture();
    const second = { ...f.effect, offsetX: 5, offsetY: 3 };
    f.render(f.node, f.effect);
    f.render(f.node, second);
    f.render(f.node, f.effect);
    f.render(f.node, second);
    expect(f.stats.reads).toHaveLength(2);
    expect(f.stats.paints).toBe(2);
  });

  it("re-reads when the node content is replaced", () => {
    const f = fixture();
    f.render(f.node);
    f.render({ ...f.node, fill: "#ff0000" });
    expect(f.stats.reads).toHaveLength(2);
  });

  it("re-reads when a transform is applied to a replaced node", () => {
    const f = fixture();
    f.render(f.node);
    f.render({ ...f.node, rotation: 15, transform: { a: 1, b: 0, c: 0, d: 1, e: 4, f: 2 } });
    expect(f.stats.reads).toHaveLength(2);
  });

  it("re-reads when the clip/mask resource generation changes", () => {
    const f = fixture();
    f.render(f.node, f.effect, "mask:1");
    f.render(f.node, f.effect, "mask:2");
    expect(f.stats.reads).toHaveLength(2);
  });

  it("reuses the logical-size bitmap when only the viewport scale changes", () => {
    const f = fixture();
    f.render();
    const zoomed = f.makeContext();
    f.render(f.node, f.effect, undefined, zoomed);
    expect(f.stats.reads).toHaveLength(1);
    expect(f.stats.draws).toHaveLength(2);
    expect(f.stats.draws[1]).toEqual([f.node.x, f.node.y, f.node.width, f.node.height]);
  });

  it("keeps the entry valid when undo restores the previous node object", () => {
    const f = fixture();
    const before = f.node;
    const after = { ...before, fill: "#00ff00" };
    f.render(before);
    f.render(after);
    f.render(before);
    expect(f.stats.reads).toHaveLength(2);
  });

  it("bounds entries per node by count", () => {
    const f = fixture();
    for (let i = 0; i < 5; i += 1) f.render(f.node, { ...f.effect, offsetX: i });
    expect(f.stats.reads).toHaveLength(5);
    f.render(f.node, { ...f.effect, offsetX: 0 });
    expect(f.stats.reads).toHaveLength(6);
    f.render(f.node, { ...f.effect, offsetX: 4 });
    expect(f.stats.reads).toHaveLength(6);
  });

  it("bounds retained pixels per node", () => {
    const f = fixture({ width: 2001, height: 2000 });
    for (let i = 0; i < 4; i += 1) f.render(f.node, { ...f.effect, offsetX: i });
    expect(f.stats.reads).toHaveLength(4);
    f.render(f.node, { ...f.effect, offsetX: 0 });
    expect(f.stats.reads).toHaveLength(5);
    f.render(f.node, { ...f.effect, offsetX: 3 });
    expect(f.stats.reads).toHaveLength(5);
  });
});
