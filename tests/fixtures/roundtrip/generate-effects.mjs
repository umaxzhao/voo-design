// Generates effects.psd: two layers, the top one with a drop shadow.
// Run from the repo root with node_modules installed:
//   node tests/fixtures/roundtrip/generate-effects.mjs
import { writeFile } from 'node:fs/promises';
import { writePsd } from 'ag-psd';

const pixels = (w, h, color) => ({
  width: w,
  height: h,
  data: new Uint8ClampedArray(Array.from({ length: w * h }, () => color).flat()),
});

const effects = {
  dropShadow: [{
    enabled: true,
    color: { r: 0, g: 0, b: 0 },
    opacity: 0.6,
    angle: 120,
    distance: { value: 12, units: 'Pixels' },
    size: { value: 6, units: 'Pixels' },
    choke: { value: 2, units: 'Pixels' },
    blendMode: 'multiply',
  }],
};

const psd = writePsd({
  width: 80,
  height: 60,
  children: [
    { name: 'Backdrop', left: 0, top: 0, imageData: pixels(80, 60, [240, 240, 240, 255]) },
    { name: 'Shadowed', left: 20, top: 15, imageData: pixels(40, 30, [200, 80, 40, 255]), effects },
  ],
}, { generateThumbnail: false });

await writeFile(new URL('effects.psd', import.meta.url), new Uint8Array(psd));
console.log('wrote effects.psd', psd.length, 'bytes');
