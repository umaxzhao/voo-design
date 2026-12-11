import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearExternalImageProbeCache,
  externalImageSizeResolver,
  probeExternalImageSizes,
} from "../../src/canvas/editor/html_import_probe.js";
import { parseHtmlStringToAst } from "../../src/canvas/editor/html_import_parser.js";
import { htmlTreeToDocument } from "../../src/canvas/editor/html_import_document.js";

const external = "https://cdn.example.test/photo.png";

beforeEach(() => clearExternalImageProbeCache());

describe("external image probing", () => {
  it("HEADs only external img sources and keeps the headers", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(null, { status: 200, headers: { "content-type": "image/png", "content-length": "1234" } }),
    );
    const probes = await probeExternalImageSizes(
      `<img src="${external}"><img src="/local.png"><img src="data:image/png;base64,AA==">`,
      { fetchImpl },
    );
    // One HEAD per external source, plus the ranged GET that reads its header.
    const headCalls = fetchImpl.mock.calls.filter(([, options]) => options?.method === "HEAD");
    expect(headCalls).toHaveLength(1);
    expect(headCalls[0][0]).toBe(external);
    expect(fetchImpl.mock.calls.filter(([src]) => src !== external)).toHaveLength(0);
    expect(probes.get(external)).toMatchObject({ contentType: "image/png", contentLength: 1234 });
  });

  it("records a reason when HEAD fails", async () => {
    const notFound = vi.fn(async () => new Response(null, { status: 404 }));
    const offline = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    const missing = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl: notFound });
    clearExternalImageProbeCache();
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

describe("range GET header parsing", () => {
  // A PNG signature + IHDR carrying an 8x4 picture; only the header is read.
  const pngBytes = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x04,
    0x08, 0x06, 0x00, 0x00, 0x00,
  ]);
  const fetchImpl = (getResponse) => vi.fn(async (_url, options) =>
    options?.method === "HEAD"
      ? new Response(null, { status: 200, headers: { "content-type": "image/png", "content-length": "999999" } })
      : getResponse(),
  );

  it("reads the real pixel size from a ranged GET", async () => {
    const impl = fetchImpl(() => new Response(pngBytes, { status: 206, headers: { "content-type": "image/png" } }));
    const probes = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl: impl });
    const getCall = impl.mock.calls.find(([, options]) => options?.method !== "HEAD");
    expect(getCall[1].headers).toMatchObject({ Range: "bytes=0-2047" });
    expect(externalImageSizeResolver(probes)(external)).toEqual({ width: 8, height: 4 });
  });

  it("falls back to the placeholder when the ranged GET fails", async () => {
    const impl = fetchImpl(() => { throw new TypeError("Failed to fetch"); });
    const probes = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl: impl });
    expect(externalImageSizeResolver(probes)(external)).toEqual({ headOnly: true });
  });
});

describe("servers that ignore Range", () => {
  const pngBytes = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x04,
    0x08, 0x06, 0x00, 0x00, 0x00,
  ]);
  it("parses the header of a full 200 response without draining it", async () => {
    let sent = 0;
    let canceled = false;
    const body = new ReadableStream({
      pull(controller) {
        const chunk = pngBytes.slice(sent, Math.min(sent + 16, pngBytes.length));
        sent += chunk.length;
        if (chunk.length) controller.enqueue(chunk);
        if (sent >= pngBytes.length) {
          // Pretend the rest of a large file follows in later chunks.
          controller.enqueue(new Uint8Array(64 * 1024));
        }
      },
      cancel() { canceled = true; },
    });
    const fetchImpl = vi.fn(async (_url, options) =>
      options?.method === "HEAD"
        ? new Response(null, { status: 200, headers: { "content-type": "image/png" } })
        : new Response(body, { status: 200, headers: { "content-type": "image/png" } }),
    );
    const probes = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl });
    expect(externalImageSizeResolver(probes)(external)).toEqual({ width: 8, height: 4 });
    expect(canceled).toBe(true);
  });

  it("caches a probed source", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
    await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl });
    const calls = fetchImpl.mock.calls.length;
    await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl });
    expect(fetchImpl.mock.calls.length).toBe(calls);
  });
});

describe("late AVIF ispe", () => {
  it("reads further when the ispe box sits past the first 2048 bytes", async () => {
    const filler = new Uint8Array(3000);
    const ispe = Uint8Array.from([0, 0, 0, 20, 0x69, 0x73, 0x70, 0x65, 0, 0, 0, 0, 0, 0, 0, 64, 0, 0, 0, 48]);
    const file = new Uint8Array(20 + filler.length + ispe.length);
    file.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x6d, 0x69, 0x66, 0x31], 0);
    file.set(filler, 20);
    file.set(ispe, 20 + filler.length);
    const fetchImpl = vi.fn(async (_url, options) =>
      options?.method === "HEAD"
        ? new Response(null, { status: 200, headers: { "content-type": "image/avif" } })
        : new Response(file.slice(0, 4096), { status: 206, headers: { "content-type": "image/avif" } }),
    );
    const probes = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl });
    expect(externalImageSizeResolver(probes)(external)).toEqual({ width: 64, height: 48 });
  });
});

describe("early cancellation", () => {
  const pngBytes = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x04,
    0x08, 0x06, 0x00, 0x00, 0x00,
  ]);
  it("stops reading as soon as the header is complete", async () => {
    let sent = 0;
    let pulled = 0;
    let canceled = false;
    const body = new ReadableStream({
      pull(controller) {
        const chunk = pngBytes.slice(sent, Math.min(sent + 8, pngBytes.length));
        sent += chunk.length;
        // After the header, only a slow tail would follow.
        const out = chunk.length ? chunk : new Uint8Array(1024);
        pulled += out.length;
        controller.enqueue(out);
      },
      cancel() { canceled = true; },
    });
    const fetchImpl = vi.fn(async (_url, options) =>
      options?.method === "HEAD"
        ? new Response(null, { status: 200, headers: { "content-type": "image/png" } })
        : new Response(body, { status: 200, headers: { "content-type": "image/png" } }),
    );
    const probes = await probeExternalImageSizes(`<img src="${external}">`, { fetchImpl });
    expect(externalImageSizeResolver(probes)(external)).toEqual({ width: 8, height: 4 });
    expect(canceled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(64);
  });
});
