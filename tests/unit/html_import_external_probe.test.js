import { describe, expect, it, vi } from "vitest";
import {
  externalImageSizeResolver,
  probeExternalImageSizes,
} from "../../src/canvas/editor/html_import_probe.js";
import { parseHtmlStringToAst } from "../../src/canvas/editor/html_import_parser.js";
import { htmlTreeToDocument } from "../../src/canvas/editor/html_import_document.js";

const external = "https://cdn.example.test/photo.png";

describe("external image probing", () => {
  it("HEADs only external img sources and keeps the headers", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(null, { status: 200, headers: { "content-type": "image/png", "content-length": "1234" } }),
    );
    const probes = await probeExternalImageSizes(
      `<img src="${external}"><img src="/local.png"><img src="data:image/png;base64,AA==">`,
      { fetchImpl },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe(external);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ method: "HEAD" });
    expect(probes.get(external)).toMatchObject({ contentType: "image/png", contentLength: 1234 });
  });

  it("records a reason when HEAD fails", async () => {
    const notFound = vi.fn(async () => new Response(null, { status: 404 }));
    const offline = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    const missing = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl: notFound });
    const network = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl: offline });
    expect(externalImageSizeResolver(missing)(external)).toEqual({ error: "404" });
    expect(externalImageSizeResolver(network)(external)).toEqual({ error: "network" });
  });

  it("marks a reachable image whose pixel size HEAD cannot tell", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(null, { status: 200, headers: { "content-type": "image/png", "content-length": "1234" } }),
    );
    const probes = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl });
    expect(externalImageSizeResolver(probes)(external)).toEqual({ headOnly: true });
  });

  it("keeps the 16:9 placeholder and reports the probe outcome in the document", () => {
    const ast = parseHtmlStringToAst(`<img src="${external}">`);
    const failed = htmlTreeToDocument(ast, { width: 200, height: 200, imageSizeResolver: () => ({ error: "404" }) });
    expect(failed.warnings).toContain("img-fetch-404");
    expect(failed.doc.nodes.find((node) => node.kind === "image")).toMatchObject({ width: 200, height: 113 });
    const known = htmlTreeToDocument(ast, { width: 200, height: 200, imageSizeResolver: () => ({ width: 120, height: 80 }) });
    expect(known.doc.nodes.find((node) => node.kind === "image")).toMatchObject({ width: 120, height: 80 });
    expect(known.warnings).toEqual([]);
  });
});
