import { describe, expect, it, vi } from "vitest";
import { createDetailSources } from "../../scripts/gpui-canvas-detail-sources.mjs";

const node = (x, extra) => ({ id: String(x), kind: "image", x, y: 0, width: 10, height: 10, ...extra });
const view = x => ({ x, y: 0, width: 100, height: 100, scale: 10 });

describe("source pixels for magnified GPUI views", () => {
  function fixture(nodes, budget = 4096) {
    const size = {width: 10, height: 12};
    const preview = {};
    const engine = {getNodeBitmap: n => n.imageId === "small" ? {} : preview, getNodeMask: () => preview};
    const load = vi.fn(async () => ({...size, close: vi.fn()}));
    const sources = createDetailSources(nodes, engine, {load, maxBytes: budget, sizeOf: b => b === preview ? size : null});
    return {sources, load};
  }
  it("decodes visible reduced originals and mattes once; releases when the view moves", async () => {
    const {sources, load} = fixture([node(1, {imageId: "photo", maskId: "alpha"}), node(2, {imageId:"photo"}),
      node(3, {imageId:"small"}), node(4, {imageId:"hidden", visible:false}), node(50, {imageId:"other"})]);
    const first = await sources.prepare(view(0));
    expect([...first.keys()]).toEqual(["photo", "alpha"]);
    const [photo, matte] = first.values();
    await sources.prepare(view(0));
    expect(load).toHaveBeenCalledTimes(2);
    const next = await sources.prepare(view(50));
    expect(photo.close).toHaveBeenCalledOnce(); expect(matte.close).toHaveBeenCalledOnce();
    expect([...next.keys()]).toEqual(["other"]);
    const other = next.get("other");
    sources.clear(); expect(other.close).toHaveBeenCalledOnce();
  });
  it("keeps total requested original bytes bounded before decode and includes image fills", async () => {
    const {sources, load} = fixture([node(1, {kind:"rect", fills:[{imageId:"pattern"}]}), node(2, {imageId:"large"})], 10*12*4);
    expect([...(await sources.prepare(view(0))).keys()]).toEqual(["pattern"]);
    expect(load).toHaveBeenCalledOnce();
    expect([...(await sources.prepare(view(50))).keys()]).toEqual([]);
  });
  it("keeps rendering other originals when a stored source cannot be decoded", async () => {
    const {sources, load} = fixture([node(1, {imageId: "broken"}), node(3, {imageId: "good", maskId: "matte"})]);
    load.mockRejectedValueOnce(new Error("damaged source"));
    expect([...(await sources.prepare(view(0))).keys()]).toEqual(["good", "matte"]);
    // The next settled view can retry a transient read failure.
    expect([...(await sources.prepare(view(0))).keys()].sort()).toEqual(["broken", "good", "matte"]);
    expect(load).toHaveBeenCalledTimes(4);
  });

});
