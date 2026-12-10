import { describe, expect, it } from "vitest";
import { parseHtmlStringToAst } from "../../src/canvas/editor/html_import_parser.js";
import { htmlTreeToDocument } from "../../src/canvas/editor/html_import_document.js";

const TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("HTML <img>", () => {
  it("uses the intrinsic size of a data URL when CSS gives none", () => {
    const ast = parseHtmlStringToAst(`<img src="${TINY_PNG}">`);
    const { doc } = htmlTreeToDocument(ast, { width: 200, height: 200 });
    const image = doc.nodes.find((node) => node.kind === "image");
    expect(image).toBeTruthy();
    expect(image.src).toBe(TINY_PNG);
    expect({ width: image.width, height: image.height }).toEqual({ width: 1, height: 1 });
  });

  it("keeps an explicit CSS size", () => {
    const ast = parseHtmlStringToAst(`<img src="${TINY_PNG}" style="width:40px;height:30px">`);
    const { doc } = htmlTreeToDocument(ast, { width: 200, height: 200 });
    const image = doc.nodes.find((node) => node.kind === "image");
    expect({ width: image.width, height: image.height }).toEqual({ width: 40, height: 30 });
  });
});
