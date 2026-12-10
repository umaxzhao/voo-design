import { describe, expect, it, vi } from "vitest";
import {
  extractProtocolJson,
  parseNanoBananaProtocol,
  planNanoBananaQueue,
  runNanoBananaQueue,
} from "../../src/content/nano_banana_protocol.js";

const payload = {
  version: 1,
  kind: "nano-banana-layers",
  layers: [
    { id: "title", type: "text", name: "Title", x: 10, y: 20, width: 200, height: 40, text: "Hello", style: { fill: "#ffffff", fontSize: 28, fontWeight: "700" } },
    { id: "card", type: "shape", kind: "rect", x: 0, y: 0, width: 320, height: 180, fill: "#101014" },
    { id: "icon", type: "svg", x: 8, y: 8, width: 24, height: 24, svg: "<svg viewBox='0 0 10 10'><circle cx='5' cy='5' r='4' /></svg>" },
    { id: "photo", type: "image", assetId: "asset-1", x: 0, y: 0, width: 100, height: 80 },
  ],
  assets: {
    "asset-1": { mime: "image/png", dataUrl: "data:image/png;base64,AAAA" },
  },
};

describe("Nano Banana protocol", () => {
  it("parses layers and assets into a normalized local design", () => {
    const parsed = parseNanoBananaProtocol(JSON.stringify(payload));
    expect(parsed.layers.map((layer) => layer.type)).toEqual(["text", "shape", "svg", "image"]);
    expect(parsed.layers[0]).toMatchObject({ id: "title", text: "Hello", style: { fontSize: 28, fontWeight: "700" } });
    expect(parsed.layers[1]).toMatchObject({ kind: "rect", fill: "#101014" });
    expect(parsed.layers[3]).toMatchObject({ assetId: "asset-1", fit: "cover" });
    expect(parsed.assets["asset-1"].mime).toBe("image/png");
  });

  it("extracts a fenced JSON reply and ignores surrounding prose", () => {
    const text = `Here is the design:\n\`\`\`json\n${JSON.stringify(payload)}\n\`\`\`\nDone.`;
    expect(extractProtocolJson(text)).toMatchObject({ kind: "nano-banana-layers" });
    expect(parseNanoBananaProtocol(text).layers).toHaveLength(4);
  });

  it("rejects an unsupported version or kind", () => {
    expect(() => parseNanoBananaProtocol({ ...payload, version: 2 })).toThrow(expect.objectContaining({ code: "unsupportedVersion" }));
    expect(() => parseNanoBananaProtocol({ ...payload, kind: "something-else" })).toThrow(expect.objectContaining({ code: "unsupportedKind" }));
  });

  it("rejects remote assets and missing image assets", () => {
    expect(() => parseNanoBananaProtocol({
      ...payload,
      assets: { "asset-1": { dataUrl: "https://example.com/x.png" } },
    })).toThrow(expect.objectContaining({ code: "invalidAsset" }));
    expect(() => parseNanoBananaProtocol({
      ...payload,
      layers: [{ id: "photo", type: "image", assetId: "missing" }],
    })).toThrow(expect.objectContaining({ code: "invalidLayer" }));
  });

  it("rejects unsupported layer types", () => {
    expect(() => parseNanoBananaProtocol({
      ...payload,
      layers: [{ id: "x", type: "video" }],
    })).toThrow(expect.objectContaining({ code: "invalidLayer" }));
  });
});

describe("Nano Banana queue", () => {
  it("accepts at most five payloads and reports the overflow", () => {
    const payloads = Array.from({ length: 7 }, (_, index) => ({ index }));
    expect(planNanoBananaQueue(payloads)).toEqual({
      accepted: payloads.slice(0, 5),
      overflow: payloads.slice(5),
    });
  });

  it("isolates a failed item and keeps processing the rest", async () => {
    const payloads = Array.from({ length: 6 }, (_, index) => ({ index }));
    const onResult = vi.fn();
    const run = vi.fn(async (item) => {
      if (item.index === 2) throw Object.assign(new Error("bad image"), { code: "itemFailed" });
      return `ok-${item.index}`;
    });
    const { results, overflow } = await runNanoBananaQueue(payloads, { run, onResult });
    expect(run).toHaveBeenCalledTimes(5);
    expect(overflow).toEqual([{ index: 5 }]);
    expect(results.map((result) => result.ok)).toEqual([true, true, false, true, true]);
    expect(results[2]).toMatchObject({ index: 2, ok: false, error: "bad image" });
    expect(onResult).toHaveBeenCalledTimes(5);
  });
});
