// Generates image-1.fig: one embedded bitmap image node.
// Run from the repo root with node_modules installed:
//   node tests/fixtures/roundtrip/generate-fig-image.mjs
import { writeFile } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { buildFigContainer } from '../../../src/canvas/figma/voo-to-fig.js';
import { NODE_KIND } from '../../../src/canvas/editor/scene_doc_factory.js';
import { createFigmaExportTemplate } from '../../../src/canvas/figma/figma-schema.js';
import { serializeFigArchive } from '../../../src/canvas/figma/fig-file.js';

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

function png(width, height, [r, g, b, a]) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = y * stride + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const hash = new Uint8Array(20).fill(9);
const hashHex = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
const image = { hash, hashHex, bytes: png(8, 8, [220, 80, 40, 255]), name: 'cover' };
const scene = {
  width: 200,
  height: 120,
  nodes: [{
    id: 'image',
    kind: NODE_KIND.IMAGE,
    imageId: 'cover',
    name: 'Cover',
    x: 20,
    y: 20,
    width: 120,
    height: 80,
    visible: true,
  }],
};
const container = buildFigContainer(scene, await createFigmaExportTemplate(), {
  imageAssets: new Map([['cover', image]]),
});
const archive = await serializeFigArchive(container, {
  name: 'Image',
  images: new Map([['cover', image]]),
});
await writeFile(new URL('image-1.fig', import.meta.url), archive);
console.log('wrote image-1.fig', archive.length, 'bytes');
