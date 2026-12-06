import { expect, it } from 'vitest';
import { validateAndRepairNodes } from '../../../src/canvas/agent/html_pipeline/node_integrity.js';

it('clamps off-canvas elements, drops degenerate/broken paths, and repairs text wrapping', () => {
  const frame = { x: 0, y: 0, width: 900, height: 1200 };
  const raw = [
    { key: 'ok-card', type: 'frame', x: 40, y: 40, width: 820, height: 200, autoLayout: { direction: 'vertical', gap: -4, padding: { top: -8, left: 24 } } },
    { key: 'overflow-box', type: 'rect', x: 800, y: 1150, width: 250, height: 120 },
    { key: 'nan-node', type: 'rect', x: Number.NaN, y: 10, width: 50, height: 50 },
    { key: 'bad-path', type: 'path', x: 10, y: 10, width: 24, height: 24, d: 'M NaN 0 L 10 10' },
    { key: 'good-path', type: 'path', x: 10, y: 10, width: 24, height: 24, d: 'M 0 0 L 24 24' },
    { key: 'wide-text', type: 'text', x: 750, y: 300, width: 300, height: 12, fontSize: 20, text: 'Overflowing title' },
    { key: 'orphan', type: 'rect', parentKey: 'missing-parent', x: 20, y: 20, width: 40, height: 40 },
  ];

  const { nodes, stats } = validateAndRepairNodes(raw, frame);
  expect(stats.dropped).toBe(2); // nan-node + bad-path
  expect(stats.autoLayoutFrames).toBe(1);
  expect(nodes.find((n) => n.key === 'bad-path')).toBeUndefined();
  expect(nodes.find((n) => n.key === 'good-path')).toBeDefined();

  const card = nodes.find((n) => n.key === 'ok-card');
  expect(card.autoLayout.gap).toBe(0);
  expect(card.autoLayout.padding.top).toBe(0);
  expect(card.autoLayout.padding.left).toBe(24);

  const overflow = nodes.find((n) => n.key === 'overflow-box');
  expect(overflow.x + overflow.width).toBeLessThanOrEqual(900);
  expect(overflow.y + overflow.height).toBeLessThanOrEqual(1200);

  const wideText = nodes.find((n) => n.key === 'wide-text');
  expect(wideText.x + wideText.width).toBeLessThanOrEqual(900);
  expect(wideText.height).toBeGreaterThanOrEqual(23);
  expect(wideText.boxWidth).toBe(150);

  const orphan = nodes.find((n) => n.key === 'orphan');
  expect(orphan.parentKey).toBeUndefined();
});

it('nudges headline slightly upward when it accidentally collides with top edge of sibling image slot', () => {
  const frame = { x: 0, y: 0, width: 900, height: 1200 };
  const raw = [
    { key: 'headline', type: 'text', x: 60, y: 170, width: 400, height: 40, fontSize: 32, text: 'NEON TOKYO 2026' },
    { key: 'hero-img', type: 'rect', x: 60, y: 200, width: 780, height: 500, imagePrompt: 'Cyberpunk Tokyo synth' },
  ];
  const { nodes } = validateAndRepairNodes(raw, frame);
  const headline = nodes.find((n) => n.key === 'headline');
  expect(headline.y + headline.height).toBeLessThanOrEqual(194);
});

it('rescues invisible same-color text on dark or light containers', () => {
  const frame = { x: 0, y: 0, width: 800, height: 600 };
  const raw = [
    { key: 'dark-card', type: 'frame', x: 20, y: 20, width: 300, height: 120, fill: '#0B0D0C', fillOpacity: 1 },
    { key: 'dark-text', type: 'text', parentKey: 'dark-card', x: 40, y: 40, width: 200, height: 24, fontSize: 16, fill: '#111111', fillOpacity: 1, text: 'Invisible dark text' },
    { key: 'light-card', type: 'frame', x: 20, y: 180, width: 300, height: 120, fill: '#FAFAFA', fillOpacity: 1 },
    { key: 'light-text', type: 'text', parentKey: 'light-card', x: 40, y: 200, width: 200, height: 24, fontSize: 16, fill: '#FFFFFF', fillOpacity: 1, text: 'Invisible light text' },
  ];
  const { nodes } = validateAndRepairNodes(raw, frame);
  expect(nodes.find((n) => n.key === 'dark-text').fill).toBe('#F5F5F5');
  expect(nodes.find((n) => n.key === 'light-text').fill).toBe('#111111');
});
