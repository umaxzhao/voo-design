import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildPresentationPptx } from "../../src/canvas/presentation/presentation-pptx.js";
import { packPresentationPptx, packPresentationPptxAsync } from "../../src/canvas/presentation/presentation-pptx-zip.js";

/** Minimal STORE-only ZIP reader: enough for the PPTX package. */
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd -= 1;
  if (eocd < 0) throw new Error("ZIP end record not found");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error("bad central directory");
    const method = view.getUint16(offset + 10, true);
    const size = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (method !== 0) throw new Error(`unexpected compression for ${name}`);
    const localName = view.getUint16(localOffset + 26, true);
    const localExtra = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localName + localExtra;
    entries.set(name, bytes.subarray(start, start + size));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const text = (overrides) => ({
  id: "t1", kind: "text", text: "今日训练 60 kg",
  x: 20, y: 40, width: 300, height: 40,
  fontSize: 28, fontWeight: 700, lineHeight: 1.2, fontFamily: "Inter",
  fill: "#F5F4EC", opacity: 1, rotation: 0, align: "left",
  ...overrides,
});

const rect = (overrides) => ({
  id: "r1", kind: "rect", x: 20, y: 300, width: 200, height: 80,
  fill: "#C8F04A", stroke: "transparent", strokeWidth: 0, opacity: 1, rotation: 0,
  ...overrides,
});

describe("PPTX package integrity", () => {
  it("keeps relationships, content types and geometry consistent", async () => {
    const png = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    );
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 600, width: 300, height: 200,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const nodes = [
      rect(),
      { ...rect(), id: "r2", x: 120, y: 620, width: 120, height: 80, gradient: { type: "linear", angle: 180, stops: [{ color: "#ffffff", position: 0 }, { color: "#000000", position: 100 }] } },
      text({ rotation: 15 }),
      { ...text(), id: "t2", text: "竖排", direction: "vertical", x: 330, y: 40, width: 40, height: 160 },
      clip,
      { ...rect(), id: "r3", parentId: "c1", x: 10, y: 610, width: 100, height: 60 },
      { id: "i1", kind: "image", imageId: "img1", x: 20, y: 700, width: 120, height: 80, fill: "transparent", opacity: 1, rotation: 0, crop: { x: 0, y: 0, width: 1, height: 1 } },
    ];
    const { blob, warnings } = await buildPresentationPptx(
      { title: "package", width: 393, height: 852, pages: [{ id: "p1", doc: { version: 2, width: 393, height: 852, nodes }, notes: "备注" }] },
      { resolveImage: async () => ({ bytes: png, width: 1, height: 1, mimeType: "image/png" }) },
    );
    expect(warnings).toEqual([]);
    const entries = readZip(new Uint8Array(await blob.arrayBuffer()));
    const names = new Set([...entries.keys()].map((name) => name.replace(/^\.\//, "")));

    // Every relationship resolves to a real part.
    for (const [name, data] of entries) {
      if (!name.endsWith(".rels")) continue;
      const base = name.split("/").slice(0, -2).join("/");
      const xml = new TextDecoder().decode(data);
      for (const [, target] of xml.matchAll(/Target="([^"]+)"/g)) {
        const resolved = new URL(target, `file:///${base}/`).pathname
          .replace(/^\/+/, "")
          .replace(/^\.\//, "");
        expect(names.has(resolved), `${name} -> ${resolved} `).toBe(true);
      }
    }

    // Every part has a content type.
    const types = new TextDecoder().decode(entries.get("[Content_Types].xml"));
    const defaults = new Set([...types.matchAll(/Extension="([^"]+)"/g)].map((m) => m[1]));
    const overrides = new Set([...types.matchAll(/PartName="\/([^"]+)"/g)].map((m) => m[1]));
    for (const name of names) {
      if (name === "[Content_Types].xml") continue;
      expect(overrides.has(name) || defaults.has(name.split(".").pop()), name).toBe(true);
    }

    // Slide geometry stays inside the slide box and media is only the image.
    const presentation = new TextDecoder().decode(entries.get("ppt/presentation.xml"));
    const [, cx, cy] = presentation.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/).map(Number);
    const slides = [...names].filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    expect(slides).toHaveLength(1);
    const slide = new TextDecoder().decode(entries.get(slides[0]));
    for (const [, x, y, w, h] of slide.matchAll(/<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/g)) {
      const [left, top, width, height] = [x, y, w, h].map(Number);
      expect(left + width).toBeLessThanOrEqual(cx + 10);
      expect(top + height).toBeLessThanOrEqual(cy + 10);
    }
    expect([...names].filter((name) => name.startsWith("ppt/media/"))).toHaveLength(1);
    expect(slide).toContain("今日训练");
    const notes = new TextDecoder().decode(entries.get("ppt/notesSlides/notesSlide1.xml"));
    expect(notes).toContain("备注");
  });

  it("chunked packing is byte-identical and abortable", async () => {
    const entries = [
      ["a.xml", "<a>hello</a>"],
      ["empty.txt", ""],
      ["media/big.bin", Uint8Array.from({ length: 512 * 1024 }, (_, index) => (index * 31) % 251)],
    ];
    const sync = packPresentationPptx(entries);
    for (const yieldEvery of [4096, 65536, 1 << 20]) {
      const asyncBytes = await packPresentationPptxAsync(entries, { yieldEvery });
      expect(Buffer.compare(Buffer.from(asyncBytes), Buffer.from(sync))).toBe(0);
    }
    const controller = new AbortController();
    controller.abort();
    await expect(packPresentationPptxAsync(entries, { signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
  });
});
