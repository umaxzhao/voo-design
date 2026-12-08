import { expect, it } from 'vitest';
import { validateAndRepairNodes } from '../../../src/canvas/agent/html_pipeline/node_integrity.js';
import { htmlToNodes } from '../../../src/canvas/agent/html_pipeline/html_to_nodes.js';

it('clamps off-canvas elements, drops degenerate/broken paths, and repairs text wrapping', () => {
  const frame = { x: 0, y: 0, width: 900, height: 1200 };
  const raw = [
    { key: 'ok-card', type: 'frame', x: 40, y: 40, width: 820, height: 200, autoLayout: { direction: 'vertical', gap: -4, padding: { top: -8, left: 24 } } },
    { key: 'overflow-box', type: 'rect', x: 800, y: 1150, width: 250, height: 120 },
    { key: 'nan-node', type: 'rect', x: Number.NaN, y: 10, width: 50, height: 50 },
    { key: 'bad-path', type: 'path', x: 10, y: 10, width: 24, height: 24, d: 'M NaN 0 L 10 10' },
    { key: 'good-path', type: 'path', x: 10, y: 10, width: 24, height: 24, d: 'M 0 0 L 24 24' },
    { key: 'wide-text', type: 'text', x: 750, y: 300, width: 300, height: 12, fontSize: 20, text: 'Overflowing title' },
    { key: 'wrapped-wide-text', type: 'text', x: 750, y: 360, width: 300, boxWidth: 300, height: 48, fontSize: 16, text: 'Overflowing wrapped paragraph' },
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

  // Single-line text shifts left instead of truncating right-edge glyphs
  const wideText = nodes.find((n) => n.key === 'wide-text');
  expect(wideText.x).toBe(592);
  expect(wideText.x + wideText.width).toBeLessThanOrEqual(900);
  expect(wideText.height).toBeGreaterThanOrEqual(23);

  // Multiline text clamps boxWidth to remaining canvas width
  const wrappedWide = nodes.find((n) => n.key === 'wrapped-wide-text');
  expect(wrappedWide.boxWidth).toBe(150);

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

it('keeps span/div tag badges as unified Auto Layout frames containing their text instead of splitting into siblings', () => {
  const baseStyle = {
    display: 'inline-block', visibility: 'visible', opacity: '1', backgroundColor: '#d4a373',
    backgroundImage: 'none', borderWidth: '0px', borderRadius: '999px', fontFamily: 'Inter',
    fontSize: '12px', fontWeight: '500', color: '#100e0d', letterSpacing: '0px', lineHeight: '16px',
    textAlign: 'center', whiteSpace: 'nowrap', paddingTop: '4px', paddingRight: '10px', paddingBottom: '4px', paddingLeft: '10px',
  };
  const makeTag = (id, label, x) => {
    const text = { nodeType: 3, textContent: label };
    const el = {
      nodeType: 1, tagName: 'SPAN', dataset: { vooId: id }, css: { ...baseStyle },
      childNodes: [text], children: [], getAttribute: () => null,
      getBoundingClientRect: () => ({ x, y: 10, width: 68, height: 24 }),
    };
    return el;
  };
  const tag1 = makeTag('tag-jasmine', 'Jasmine', 0);
  const tag2 = makeTag('tag-peach', 'Peach', 76);
  const row = {
    nodeType: 1, tagName: 'DIV', dataset: { vooId: 'flavor-row' },
    css: { ...baseStyle, display: 'flex', flexDirection: 'row', gap: '8px', backgroundColor: 'transparent', paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px' },
    childNodes: [tag1, tag2], children: [tag1, tag2], getAttribute: () => null,
    getBoundingClientRect: () => ({ x: 0, y: 10, width: 160, height: 24 }),
  };
  tag1.parentElement = row;
  tag2.parentElement = row;
  const doc = {
    body: row,
    defaultView: { getComputedStyle: (el) => el.css },
    createRange: () => ({
      selectNodeContents() {},
      getClientRects: () => [{ x: 10, y: 14, width: 48, height: 16 }],
      getBoundingClientRect: () => ({ x: 10, y: 14, width: 48, height: 16 }),
    }),
  };
  const nodes = htmlToNodes(doc);
  const badge1 = nodes.find((n) => n.key === 'tag-jasmine');
  const text1 = nodes.find((n) => n.key === 'tag-jasmine/text:0');
  expect(badge1.type).toBe('frame');
  expect(badge1.autoLayout).toMatchObject({ direction: 'horizontal', alignItems: 'center', justifyContent: 'center' });
  expect(text1.parentKey).toBe('tag-jasmine');
});

it('rescues dark default text over full-bleed dark photo scrim while preserving dark text inside white cards', () => {
  const frame = { x: 0, y: 0, width: 1200, height: 800 };
  const raw = [
    { key: 'hero-photo', type: 'rect', x: 0, y: 0, width: 1200, height: 800, imagePrompt: 'Alpine road at twilight' },
    { key: 'hero-scrim', type: 'rect', x: 0, y: 0, width: 1200, height: 800, fill: 'linear-gradient(to top, #000000bf, #00000000)', fillOpacity: 1 },
    { key: 'nav-link', type: 'text', x: 600, y: 40, width: 90, height: 20, fontSize: 14, fill: '#111111', fillOpacity: 1, text: 'Models' },
    { key: 'white-card', type: 'frame', x: 80, y: 500, width: 320, height: 180, fill: '#FFFFFF', fillOpacity: 1 },
    { key: 'card-title', type: 'text', parentKey: 'white-card', x: 100, y: 520, width: 200, height: 24, fontSize: 18, fill: '#111111', fillOpacity: 1, text: 'White card heading' },
  ];
  const { nodes } = validateAndRepairNodes(raw, frame);
  expect(nodes.find((n) => n.key === 'nav-link').fill).toBe('#F5F5F5');
  expect(nodes.find((n) => n.key === 'card-title').fill).toBe('#111111');
});

it('preserves crisp white hero text over photo + dark scrim inside light-mode pages (never falls through to light body)', () => {
  const frame = { x: 0, y: 0, width: 1440, height: 2400 };
  const raw = [
    { key: 'page-root', type: 'frame', x: 0, y: 0, width: 1440, height: 2400, fill: '#F4EFE6', fillOpacity: 1 },
    { key: 'hero-section', type: 'frame', parentKey: 'page-root', x: 0, y: 80, width: 1440, height: 680, fill: 'transparent', fillOpacity: 0 },
    { key: 'hero-photo', type: 'rect', parentKey: 'hero-section', x: 0, y: 80, width: 1440, height: 680, imagePrompt: 'Sunlit Lisbon ceramic studio' },
    { key: 'hero-scrim', type: 'rect', parentKey: 'hero-section', x: 0, y: 80, width: 1440, height: 680, fill: 'linear-gradient(to top, #000000b3, #00000033, #00000000)', fillOpacity: 1 },
    { key: 'hero-title', type: 'text', parentKey: 'hero-section', x: 56, y: 420, width: 640, height: 84, fontSize: 72, fill: '#ffffff', fillOpacity: 1, text: '手工陶艺与线香' },
  ];
  const { nodes } = validateAndRepairNodes(raw, frame);
  expect(nodes.find((n) => n.key === 'hero-title').fill).toBe('#ffffff');
});

it('wraps multi-path SVG icons in a fixed-size non-autoLayout frame so button flex gaps never split arrow strokes', () => {
  const baseStyle = {
    display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', visibility: 'visible', opacity: '1',
    backgroundColor: '#111111', backgroundImage: 'none', borderWidth: '0px', borderRadius: '8px',
    fontFamily: 'Inter', fontSize: '14px', fontWeight: '600', color: '#ffffff', stroke: '#ffffff', fill: 'none', strokeWidth: '2',
    paddingTop: '10px', paddingRight: '16px', paddingBottom: '10px', paddingLeft: '16px',
  };
  const path1 = { nodeType: 1, tagName: 'path', css: { ...baseStyle, display: 'inline' }, children: [], childNodes: [], getAttribute: (k) => (k === 'd' ? 'M 5 12 L 19 12' : null) };
  const path2 = { nodeType: 1, tagName: 'path', css: { ...baseStyle, display: 'inline' }, children: [], childNodes: [], getAttribute: (k) => (k === 'd' ? 'M 12 5 L 19 12 L 12 19' : null) };
  const svg = {
    nodeType: 1, tagName: 'svg', dataset: { vooId: 'arrow-icon' }, css: { ...baseStyle, display: 'block' },
    children: [path1, path2], childNodes: [path1, path2],
    getAttribute: (k) => (k === 'viewBox' ? '0 0 24 24' : null),
    getBoundingClientRect: () => ({ x: 120, y: 12, width: 16, height: 16 }),
  };
  const btn = {
    nodeType: 1, tagName: 'BUTTON', dataset: { vooId: 'cta-btn' }, css: { ...baseStyle },
    children: [svg], childNodes: [svg], getAttribute: () => null,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 160, height: 40 }),
  };
  svg.parentElement = btn;
  const doc = { body: btn, defaultView: { getComputedStyle: (el) => el.css }, createRange: () => ({ selectNodeContents() {}, getClientRects: () => [], getBoundingClientRect: () => null }) };
  const nodes = htmlToNodes(doc);
  const iconFrame = nodes.find((n) => n.key === 'arrow-icon');
  const paths = nodes.filter((n) => n.type === 'path');
  expect(iconFrame).toMatchObject({ type: 'frame', parentKey: 'cta-btn', width: 16, height: 16, layoutWidth: 'fixed', layoutHeight: 'fixed' });
  expect(iconFrame.autoLayout).toBeUndefined();
  expect(paths).toHaveLength(2);
  expect(paths.every((p) => p.parentKey === 'arrow-icon' && p.layoutPosition === 'absolute')).toBe(true);
});

it('preserves white hero text over dark photo and scrim even inside a light-background page root', () => {
  const frame = { x: 0, y: 0, width: 1440, height: 2400 };
  const raw = [
    { key: 'root', type: 'frame', x: 0, y: 0, width: 1440, height: 2400, fill: '#F4EFE6', fillOpacity: 1 },
    { key: 'hero-sec', type: 'frame', parentKey: 'root', x: 0, y: 88, width: 1440, height: 680, fill: 'transparent', fillOpacity: 0 },
    { key: 'hero-photo', type: 'rect', parentKey: 'hero-sec', x: 0, y: 88, width: 1440, height: 680, imagePrompt: 'Sunlit Lisbon pottery atelier' },
    { key: 'hero-scrim', type: 'rect', parentKey: 'hero-sec', x: 0, y: 88, width: 1440, height: 680, fill: 'linear-gradient(to top, #000000b3, #00000033, #00000000)', fillOpacity: 1 },
    { key: 'hero-title', type: 'text', parentKey: 'hero-sec', x: 56, y: 520, width: 640, height: 76, fontSize: 72, fill: '#FFFFFF', fillOpacity: 1, text: 'Handmade Ceramics' },
  ];
  const { nodes } = validateAndRepairNodes(raw, frame);
  expect(nodes.find((n) => n.key === 'hero-title').fill).toBe('#FFFFFF');
});

it('preserves giant low-opacity watermarks, shifts right-aligned mono text left, and avoids slicing fill-width CJK paragraphs', () => {
  const frame = { x: 0, y: 0, width: 1440, height: 1200 };
  const raw = [
    { key: 'bg', type: 'frame', x: 0, y: 0, width: 1440, height: 1200, fill: '#FFF8F0', fillOpacity: 1 },
    { key: 'watermark', type: 'text', text: '1987', x: 80, y: 200, width: 420, height: 200, fontSize: 200, fill: '#FFFFFF', fillOpacity: 0.2 },
    { key: 'meta-right', type: 'text', text: 'MODEL: CNC-84', x: 1240, y: 120, width: 120, height: 16, fontSize: 12, fontFamily: '"Space Mono", monospace', align: 'right', fill: '#999999', fillOpacity: 1 },
    { key: 'fill-para', type: 'text', text: '在特茹河畔的古老工坊里，泥土与烟雾编织着葡萄牙南部的古老记忆。', x: 80, y: 460, width: 520, height: 72, boxWidth: 520, layoutWidth: 'fill', fontSize: 16, fill: '#222222', fillOpacity: 1 },
  ];
  const { nodes } = validateAndRepairNodes(raw, frame);
  expect(nodes.find((n) => n.key === 'watermark').fill).toBe('#FFFFFF');
  const rightMeta = nodes.find((n) => n.key === 'meta-right');
  expect(rightMeta.width).toBeGreaterThan(120);
  expect(rightMeta.x).toBeLessThan(1240);
  const para = nodes.find((n) => n.key === 'fill-para');
  expect(para.boxWidth).toBe(520);
  expect(para.height).toBeGreaterThan(72);

  // Multiline centered pull quote inside max-w-[1000px] container must keep boxWidth=1000 (never inflate past clipping parent!)
  const quoteRun = validateAndRepairNodes([
    { key: 'quote-wrap', type: 'frame', x: 220, y: 100, width: 1000, height: 260, fill: '#1A1A1A', fillOpacity: 1 },
    { key: 'quote-text', type: 'text', parentKey: 'quote-wrap', x: 220, y: 180, width: 1000, height: 106, boxWidth: 1000, layoutWidth: 'fixed', fontSize: 44, align: 'center', fill: '#FFFFFF', fillOpacity: 1, text: '好的甜甜圈和好的汽水一样，不需要复杂配方，只需要新鲜的材料和一点固执' },
  ], frame);
  const quoteNode = quoteRun.nodes.find((n) => n.key === 'quote-text');
  expect(quoteNode.boxWidth).toBe(1000);
  expect(quoteNode.width).toBe(1000);
  expect(quoteNode.height).toBeGreaterThan(106);
});
