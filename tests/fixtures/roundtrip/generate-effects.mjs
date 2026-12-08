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

const strokeEffects = (position, color) => ({
  stroke: [{
    enabled: true,
    position,
    fillType: 'color',
    blendMode: 'normal',
    opacity: 0.8,
    size: { value: 5, units: 'Pixels' },
    color,
  }],
});

const strokePsd = writePsd({
  width: 120,
  height: 80,
  children: [
    { name: 'InsideStroke', left: 15, top: 15, imageData: pixels(40, 30, [240, 220, 120, 255]),
      effects: strokeEffects('inside', { r: 0, g: 0, b: 255 }) },
    { name: 'OutsideStroke', left: 65, top: 15, imageData: pixels(40, 30, [240, 220, 120, 255]),
      effects: strokeEffects('outside', { r: 0, g: 160, b: 0 }) },
  ],
}, { generateThumbnail: false });
await writeFile(new URL('effects-stroke.psd', import.meta.url), new Uint8Array(strokePsd));

console.log('wrote effects.psd and effects-stroke.psd');
