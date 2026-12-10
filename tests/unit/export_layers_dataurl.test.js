import { describe, expect, it } from "vitest";
import { normalizeExportDataUrl } from "../../src/canvas/editor/export_data_url.js";

describe("export_layers data URL", () => {
  it("accepts a string or an object with dataUrl/url", () => {
    expect(normalizeExportDataUrl("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(normalizeExportDataUrl({ dataUrl: "data:image/png;base64,BBBB" })).toBe("data:image/png;base64,BBBB");
    expect(normalizeExportDataUrl({ url: "blob:https://example/1" })).toBe("blob:https://example/1");
  });

  it("returns an empty string for missing or non-string payloads", () => {
    for (const value of [null, undefined, {}, { dataUrl: 42 }, [], new Uint8Array([1, 2])]) {
      expect(normalizeExportDataUrl(value)).toBe("");
    }
  });
});
