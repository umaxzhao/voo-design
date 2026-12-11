import { describe, expect, it } from "vitest";
import { extractPastedImageSource } from "../../src/canvas/components/use_editor_dnd.js";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
const fakeFile = (type) => ({ type, name: `file.${type.split("/")[1]}` });
const clipboard = ({ text = "", html = "", items = [], files = [] } = {}) => ({
  getData: (type) => (type === "text/plain" ? text : type === "text/html" ? html : ""),
  items: items.map((item) => ({ type: item.type, getAsFile: () => item.file })),
  files,
});

describe("pasted clipboard formats", () => {
  it("falls back to raw SVG text from an old-style clipboard", () => {
    expect(extractPastedImageSource(clipboard({ text: SVG }))).toEqual({ kind: "svg", data: SVG });
  });

  it("reads SVG embedded in HTML", () => {
    const result = extractPastedImageSource(clipboard({ html: `<div>${SVG}</div>` }));
    expect(result.kind).toBe("svg");
    expect(result.data).toContain("<svg");
  });

  it("reads an SVG clipboard item", () => {
    const file = fakeFile("image/svg+xml");
    expect(extractPastedImageSource(clipboard({ items: [{ type: "image/svg+xml", file }] })))
      .toEqual({ kind: "svg_file", data: file });
  });

  it("reads an image file and an image URL", () => {
    const png = fakeFile("image/png");
    expect(extractPastedImageSource(clipboard({ files: [png] }))).toEqual({ kind: "file", data: png });
    expect(extractPastedImageSource(clipboard({ text: "https://x.test/a.png" })))
      .toEqual({ kind: "url", data: "https://x.test/a.png" });
  });

  it("returns null for text that carries no image", () => {
    expect(extractPastedImageSource(clipboard({ text: "hello" }))).toBe(null);
    expect(extractPastedImageSource(null)).toBe(null);
  });
});
