import { describe, expect, it } from "vitest";
import {
  decodeVooBinary,
  encodeVooBinary,
  isVooBinary,
  sniffImageMime,
  sniffMediaMime,
  VOO_BINARY_MAGIC,
} from "../../src/canvas/store/voo_binary.js";
import { base64ToBytes, bytesToBase64 } from "../../src/shared/base64.js";
import { NEUTRAL_ADJUSTMENTS } from "../../src/canvas/editor/scene_doc_factory.js";

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function pngBytes(length) {
  const bytes = new Uint8Array(length);
  bytes.set(PNG_HEADER, 0);
  for (let index = PNG_HEADER.length; index < length; index += 1) {
    bytes[index] = (index * 131) % 256;
  }
  return bytes;
}

/** A binary container with a hand-written header, like an older build wrote. */
function binaryOf(envelope) {
  const header = new TextEncoder().encode(JSON.stringify(envelope));
  const bytes = new Uint8Array(12 + header.length);
  bytes.set(new TextEncoder().encode(VOO_BINARY_MAGIC), 0);
  new DataView(bytes.buffer).setUint32(8, header.length, true);
  bytes.set(header, 12);
  return bytes;
}

function pngDataUrl(bytes) {
  return `data:image/png;base64,${bytesToBase64(bytes)}`;
}

function envelope(assets, extra = {}) {
  return {
    format: "voo-editor",
    version: 2,
    kind: "design",
    document: { pages: [], nodes: [{ kind: "image", imageId: "a" }] },
    assets,
    ...extra,
  };
}

describe("binary .voo container", () => {
  it("round-trips data-URL and byte assets, keeping the preview", () => {
    const original = pngBytes(1024);
    const vooFile = envelope(
      { a: pngDataUrl(original), b: original.slice() },
      { preview: pngDataUrl(pngBytes(64)) },
    );

    const decoded = decodeVooBinary(encodeVooBinary(vooFile));

    expect(decoded.document).toEqual(vooFile.document);
    expect(decoded.assets.a).toBe(pngDataUrl(original));
    expect(decoded.assets.b).toBe(pngDataUrl(original));
    expect(decoded.preview).toBe(pngDataUrl(pngBytes(64)));
  });

  it("drops neutral adjustments from the header and restores them on decode", () => {
    const edited = {
      ...NEUTRAL_ADJUSTMENTS,
      brightness: { ...NEUTRAL_ADJUSTMENTS.brightness, value: 20 },
    };
    const document = {
      version: 1,
      width: 10,
      height: 10,
      backgroundColor: "transparent",
      nodes: [
        { id: "a", kind: "rect", x: 1, y: 2, width: 3, height: 4, clipTo: null, adjustments: NEUTRAL_ADJUSTMENTS, fill: "#111111" },
        { id: "b", kind: "rect", x: 5, y: 6, width: 7, height: 8, adjustments: edited, fill: "#222222" },
      ],
    };
    const vooFile = { format: "voo-editor", version: 1, document, images: {} };
    const bytes = encodeVooBinary(vooFile);
    const headerLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + headerLength)));

    expect(header.document.adjustmentsOmitted).toEqual([]);
    expect(header.document.nodes[0].adjustments).toBeUndefined();
    expect(header.document.nodes[1].adjustments).toEqual(edited);

    const decoded = decodeVooBinary(bytes);
    expect(decoded.document.adjustmentsOmitted).toBeUndefined();
    // Same content and same key order as before the save.
    expect(JSON.stringify(decoded.document)).toBe(JSON.stringify(document));
    expect(decoded.document.nodes[0].adjustments).toBe(NEUTRAL_ADJUSTMENTS);
  });

  it("restores omitted adjustments in page copies too", () => {
    const sceneDoc = {
      version: 1,
      width: 10,
      height: 10,
      nodes: [{ id: "a", kind: "rect", clipTo: null, adjustments: NEUTRAL_ADJUSTMENTS, x: 1 }],
    };
    const document = { ...sceneDoc, pages: [{ id: "page", sceneDoc }] };
    const vooFile = { format: "voo-editor", version: 2, kind: "design", document, assets: {} };

    const decoded = decodeVooBinary(encodeVooBinary(vooFile));

    expect(JSON.stringify(decoded.document)).toBe(JSON.stringify(document));
    expect(decoded.document.nodes[0].adjustments).toBe(NEUTRAL_ADJUSTMENTS);
    expect(decoded.document.pages[0].sceneDoc.nodes[0].adjustments).toBe(NEUTRAL_ADJUSTMENTS);
  });

  it("decodes an old file with explicit adjustments unchanged", () => {
    const explicit = JSON.parse(JSON.stringify(NEUTRAL_ADJUSTMENTS));
    const document = {
      version: 1,
      width: 5,
      height: 5,
      nodes: [{ id: "old", kind: "rect", clipTo: null, adjustments: explicit, x: 1 }],
    };
    // No adjustmentsOmitted marker: an older file that stored the tree in full.
    const decoded = decodeVooBinary(binaryOf({ format: "voo-editor", version: 1, document, images: {} }));

    expect(JSON.stringify(decoded.document)).toBe(JSON.stringify(document));
    expect(decoded.document.nodes[0].adjustments).toEqual(explicit);
    expect(decoded.document.nodes[0].adjustments).not.toBe(NEUTRAL_ADJUSTMENTS);
  });

  it("keeps the v1 images key for v1 envelopes", () => {
    const vooFile = {
      format: "voo-editor",
      version: 1,
      document: { nodes: [] },
      images: { a: pngDataUrl(pngBytes(32)) },
    };

    const decoded = decodeVooBinary(encodeVooBinary(vooFile));

    expect(decoded.version).toBe(1);
    expect(decoded.images.a).toBe(pngDataUrl(pngBytes(32)));
  });

  it("is recognised by its magic and rejects JSON text", () => {
    const bytes = encodeVooBinary(envelope({}));

    expect(isVooBinary(bytes)).toBe(true);
    expect(isVooBinary(new TextEncoder().encode('{"format":"voo-editor"}'))).toBe(false);
  });

  it("refuses bytes that are not a binary container", () => {
    expect(() => decodeVooBinary(new TextEncoder().encode("{}"))).toThrow("voo-binary-magic-missing");
  });

  it("stores image bytes without base64 expansion", () => {
    const image = pngBytes(300_000);
    const vooFile = envelope({ a: pngDataUrl(image) });

    const binarySize = encodeVooBinary(vooFile).length;
    const jsonSize = JSON.stringify(vooFile).length;

    expect(binarySize).toBeLessThan(jsonSize);
    expect(binarySize).toBeLessThan(image.length + 2_000);
  });

  it("stores a focused page's node array once and restores it on decode", () => {
    const nodes = [{ id: "a", kind: "rect" }, { id: "b", kind: "rect" }];
    const sceneDoc = { width: 100, height: 100, nodes };
    const vooFile = {
      format: "voo-editor", version: 2, kind: "design",
      document: { ...sceneDoc, pages: [{ id: "page", sceneDoc }], editingNodeId: "page" },
    };
    const decoded = decodeVooBinary(encodeVooBinary(vooFile));
    expect(decoded.version).toBe(3);
    expect(decoded.document.pages[0].sceneDoc.nodes).toBe(decoded.document.nodes);
    expect(decoded.document.pages[0].sceneDoc).toMatchObject({ width: 100, height: 100 });
    expect(decoded.document).toEqual(vooFile.document);
  });

  it("writes less when the page shares the root node array", () => {
    const nodes = Array.from({ length: 200 }, (_, index) => ({ id: `n${index}`, kind: "rect", fill: "#123456" }));
    const make = (pageNodes) => ({
      format: "voo-editor", version: 2, kind: "design",
      document: { width: 100, height: 100, nodes,
        pages: [{ id: "page", sceneDoc: { width: 100, height: 100, nodes: pageNodes } }] },
    });
    const headerLength = (bytes) =>
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
    const shared = headerLength(encodeVooBinary(make(nodes)));
    const copied = headerLength(encodeVooBinary(make(nodes.map((node) => ({ ...node })))));
    // Exactly one node array's JSON separates the two headers.
    expect(copied - shared).toBeGreaterThanOrEqual(JSON.stringify(nodes).length - 5);
  });

  it("keeps old files and intentional empty pages unchanged", () => {
    const rootNodes = [{ id: "root", kind: "rect" }];
    const ownNodes = [{ id: "own", kind: "rect" }];
    const old = decodeVooBinary(encodeVooBinary({
      format: "voo-editor", version: 2, kind: "design",
      document: { nodes: rootNodes, pages: [{ id: "page", sceneDoc: { nodes: ownNodes } }] },
    }));
    expect(old.document.pages[0].sceneDoc.nodes).toEqual(ownNodes);
    const empty = decodeVooBinary(encodeVooBinary({
      format: "voo-editor", version: 2, kind: "design",
      document: { nodes: rootNodes, pages: [{ id: "page", sceneDoc: { nodes: [] } }] },
    }));
    expect(empty.document.pages[0].sceneDoc.nodes).toEqual([]);
  });

  it("names the MIME type from the image signature", () => {
    expect(sniffImageMime(pngBytes(16))).toBe("image/png");
    expect(sniffImageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageMime(Uint8Array.from([1, 2, 3, 4]))).toBe("application/octet-stream");
  });

  it("recognises video containers in the media path without changing image sniffing", () => {
    const ftyp = (brand) => Uint8Array.from([
      0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70,
      ...brand.split("").map((char) => char.charCodeAt(0)), 0, 0, 0, 0,
    ]);
    const ebml = (doctype) => Uint8Array.from([
      0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x86, 0x81, 0x01,
      ...doctype.split("").map((char) => char.charCodeAt(0)),
    ]);
    expect(sniffMediaMime(pngBytes(16))).toBe("image/png");
    expect(sniffImageMime(ftyp("isom"))).toBe("application/octet-stream");
    expect(sniffMediaMime(ftyp("isom"))).toBe("video/mp4");
    expect(sniffMediaMime(ftyp("qt  "))).toBe("video/quicktime");
    expect(sniffMediaMime(ebml("webm"))).toBe("video/webm");
    expect(sniffMediaMime(ebml("matroska"))).toBe("video/x-matroska");
    expect(sniffMediaMime(Uint8Array.from([1, 2, 3, 4]))).toBe("application/octet-stream");
  });

  it("round-trips a raw video asset with its container MIME type", () => {
    const clip = Uint8Array.from([
      0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      0, 0, 0, 0, 0x6d, 0x64, 0x61, 0x74, 0xde, 0xad, 0xbe, 0xef,
    ]);
    const decoded = decodeVooBinary(encodeVooBinary({
      format: "voo-editor", version: 2, kind: "design",
      document: { width: 10, height: 10, nodes: [] },
      assets: { "video-1": clip },
    }));
    expect(decoded.assets["video-1"]).toBe(`data:video/mp4;base64,${bytesToBase64(clip)}`);
  });
});

describe("base64 decoding", () => {
  it("decodes padded and unpadded text to the same bytes as the encoder read", () => {
    expect(base64ToBytes("AQ==")).toEqual(Uint8Array.from([1]));
    expect(base64ToBytes("AQI=")).toEqual(Uint8Array.from([1, 2]));
    expect(base64ToBytes("AQID")).toEqual(Uint8Array.from([1, 2, 3]));
  });

  it("round-trips every length modulo three", () => {
    for (let length = 0; length < 12; length += 1) {
      const bytes = new Uint8Array(length).map((_, index) => (index * 97 + 13) % 256);

      expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    }
  });
});
