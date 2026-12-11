// Regenerates image-mask-gradient.fig: one native Figma archive carrying an
// image fill, an image-filled frame used as a mask, a gradient overlay and a
// nested instance whose leaves are images. Run from the repository root:
//   node tests/fixtures/figma-images/generate.mjs
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { serializeFigArchive } from "../../../src/canvas/figma/fig-file.js";
import { loadFigmaSchema } from "../../../src/canvas/figma/figma-schema.js";

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const head = new Uint8Array(4);
  new DataView(head.buffer).setUint32(0, data.length);
  const body = Uint8Array.from([...type].map(c => c.charCodeAt(0)));
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(Uint8Array.from([...body, ...data])));
  return Uint8Array.from([...head, ...body, ...data, ...crc]);
}
/** Deterministic RGBA PNG, so the fixture is reproducible without a canvas. */
function encodePng(width, height, pixel) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width); view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  const raw = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 4);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw.set([r, g, b, a], row + 1 + x * 4);
    }
  }
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk("IHDR", header),
    ...chunk("IDAT", deflateSync(raw)),
    ...chunk("IEND", new Uint8Array()),
  ]);
}

const STRIPES = ["#ff0000", "#00ff00", "#0000ff", "#ffff00"].map(hex =>
  [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16)));
const image = encodePng(40, 10, (x) => [...STRIPES[Math.floor(x / 10)], 255]);
const hashHex = createHash("sha1").update(image).digest("hex");
const hash = new Uint8Array(Buffer.from(hashHex, "hex"));
// A flat mid-grey asset makes a native exposure change measurable.
const greyImage = encodePng(4, 4, () => [64, 64, 64, 255]);
const greyHashHex = createHash("sha1").update(greyImage).digest("hex");
const greyHash = new Uint8Array(Buffer.from(greyHashHex, "hex"));

const guid = localID => ({ sessionID: 0, localID });
const paint = (r, g, b, a = 1) => ({ type: "SOLID", color: { r, g, b, a }, opacity: 1, visible: true });
const imagePaint = (extra = {}) => ({ type: "IMAGE", visible: true, opacity: 1, image: { hash }, imageScaleMode: "FILL", ...extra });
const linear = { type: "GRADIENT_LINEAR", visible: true, opacity: 1,
  stops: [{ position: 0, color: { r: 1, g: 1, b: 1, a: 0.8 } }, { position: 1, color: { r: 0, g: 0, b: 0, a: 0 } }],
  transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 } };
// Half-size radial: its actual radius is a quarter of the node box.
const radial = { type: "GRADIENT_RADIAL", visible: true, opacity: 1,
  stops: [{ position: 0, color: { r: 1, g: 1, b: 1, a: 1 } }, { position: 1, color: { r: 1, g: 1, b: 1, a: 0 } }],
  transform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0.25 } };

const changes = [];
let nextId = 0;
const add = (type, parent, fields = {}) => {
  const { position = "!", ...rest } = fields;
  const id = nextId++;
  changes.push({
    guid: guid(id),
    ...(parent == null ? {} : { parentIndex: { guid: guid(parent), position } }),
    type,
    name: rest.name ?? type,
    visible: true,
    opacity: 1,
    size: { x: 100, y: 100 },
    ...rest,
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0, ...rest.transform },
  });
  return id;
};

const document = add("DOCUMENT", null, { name: "Images" });
const canvas = add("CANVAS", document, { name: "Page 1", position: "!" });
const board = add("FRAME", canvas, { name: "Board", position: "!", size: { x: 400, y: 300 } });
add("RECTANGLE", board, { name: "Photo", position: "!", transform: { m02: 10, m12: 10 }, size: { x: 100, y: 50 }, fillPaints: [imagePaint()] });
add("ELLIPSE", board, { name: "Ball", position: '"', transform: { m02: 130, m12: 10 }, size: { x: 80, y: 80 }, fillPaints: [imagePaint()] });
add("RECTANGLE", board, { name: "Overlay", position: "#", transform: { m02: 230, m12: 10 }, size: { x: 100, y: 80 }, fillPaints: [imagePaint(), linear] });

const maskCase = add("FRAME", board, { name: "MaskCase", position: "$", frameMaskDisabled: true, transform: { m02: 10, m12: 120 }, size: { x: 120, y: 120 } });
const ballMask = add("FRAME", maskCase, { name: "BallMask", position: "!", mask: true, maskType: "ALPHA", cornerRadius: 30, size: { x: 60, y: 60 }, fillPaints: [imagePaint()] });
add("RECTANGLE", ballMask, { name: "MaskInner", position: "!", transform: { m02: 15, m12: 15 }, size: { x: 30, y: 30 }, fillPaints: [paint(1, 1, 1)] });
add("RECTANGLE", maskCase, { name: "Shade", position: '"', transform: { m02: -10, m12: -10 }, size: { x: 80, y: 80 }, fillPaints: [paint(0, 0, 0)] });

const gradientCase = add("FRAME", board, { name: "GradientCase", position: "%", frameMaskDisabled: true, transform: { m02: 150, m12: 120 }, size: { x: 100, y: 100 } });
add("RECTANGLE", gradientCase, { name: "RadialMask", position: "!", mask: true, size: { x: 100, y: 100 }, fillPaints: [radial] });
add("RECTANGLE", gradientCase, { name: "RadialContent", position: '"', size: { x: 100, y: 100 }, fillPaints: [paint(1, 0, 0)] });

const internal = add("CANVAS", document, { name: "Internal Only Canvas", position: '"', internalOnly: true });
const iconMaster = add("SYMBOL", internal, { name: "IconMaster", position: "!", transform: { m02: 1000 }, size: { x: 60, y: 60 } });
add("RECTANGLE", iconMaster, { name: "IconImage", position: "!", size: { x: 60, y: 60 }, fillPaints: [imagePaint()] });
const badgeMaster = add("SYMBOL", internal, { name: "BadgeMaster", position: '"', transform: { m02: 1100 }, size: { x: 60, y: 60 } });
add("INSTANCE", badgeMaster, { name: "IconInstance", position: "!", symbolData: { symbolID: guid(iconMaster), uniformScaleFactor: 1 }, size: { x: 60, y: 60 } });
add("INSTANCE", board, { name: "Badge", position: "&", transform: { m02: 280, m12: 120 }, size: { x: 60, y: 60 }, symbolData: { symbolID: guid(badgeMaster), uniformScaleFactor: 1 } });

// Image paint on a stroke, per-region vector image fills, a rotated image paint
// and native image filters.
const pathBlob = (commands) => {
  const bytes = [];
  const view = new DataView(new ArrayBuffer(4));
  for (const [command, ...values] of commands) {
    bytes.push(command);
    for (const value of values) {
      view.setFloat32(0, value, true);
      bytes.push(...new Uint8Array(view.buffer));
    }
  }
  return Uint8Array.from(bytes);
};
const triangle = (x) => [[1, x, 0], [2, x + 30, 0], [2, x + 15, 25], [0]];
const paintCase = add("FRAME", board, { name: "PaintCase", position: "'", frameMaskDisabled: true, transform: { m02: 10, m12: 230 }, size: { x: 380, y: 60 } });
add("RECTANGLE", paintCase, { name: "StrokeImage", position: "!", size: { x: 80, y: 40 }, fillPaints: [], strokePaints: [imagePaint()], strokeWeight: 8 });
add("VECTOR", paintCase, { name: "RegionIcon", position: '"', transform: { m02: 90 }, size: { x: 70, y: 30 },
  fillPaints: [],
  fillGeometry: [{ windingRule: "NONZERO", commandsBlob: 0, styleID: 0 }, { windingRule: "NONZERO", commandsBlob: 1, styleID: 1 }],
  vectorData: { normalizedSize: { x: 70, y: 30 }, styleOverrideTable: [
    { styleID: 0, fillPaints: [paint(1, 0, 0)] },
    { styleID: 1, fillPaints: [imagePaint()] },
  ] } });
add("RECTANGLE", paintCase, { name: "RotatedImage", position: "#", transform: { m02: 170 }, size: { x: 40, y: 40 }, fillPaints: [imagePaint({ rotation: 90 })] });
add("RECTANGLE", paintCase, { name: "FilteredImage", position: "$", transform: { m02: 220 }, size: { x: 40, y: 40 }, fillPaints: [imagePaint({ image: { hash: greyHash }, paintFilter: { exposure: 0.5 } })] });

const schema = await loadFigmaSchema();
const bytes = await serializeFigArchive({ version: 106, schema, message: { nodeChanges: changes,
  blobs: [{ bytes: pathBlob(triangle(0)) }, { bytes: pathBlob(triangle(40)) }] } },
  { name: "Image mask gradient", images: new Map([[hashHex, { hashHex, bytes: image }], [greyHashHex, { hashHex: greyHashHex, bytes: greyImage }]]) });
await writeFile(new URL("image-mask-gradient.fig", import.meta.url), bytes);
console.log(`image-mask-gradient.fig written (${bytes.length} bytes, image ${hashHex.slice(0, 12)}…)`);
