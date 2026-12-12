import { expect, it } from 'vitest';
import { htmlToNodes } from '../../../src/canvas/agent/html_pipeline/html_to_nodes.js';

const baseStyle = {
  opacity: '1', visibility: 'visible', display: 'block', backgroundColor: 'transparent',
  backgroundImage: 'none', borderWidth: '0px', borderRadius: '0px', fontFamily: 'Inter',
  fontSize: '14px', fontWeight: '400', color: 'rgb(255, 255, 255)', letterSpacing: '0px',
  lineHeight: '20px', textAlign: 'left', whiteSpace: 'normal',
  paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px',
  fill: 'none', stroke: 'none', strokeWidth: '0', fillOpacity: '1', strokeOpacity: '1',
};

const element = (tagName, dataset, css, rect, children = [], attrs = {}) => ({
  nodeType: 1, tagName, dataset, css: { ...baseStyle, ...css }, children, childNodes: children,
  getAttribute: (name) => attrs[name] ?? null,
  getBoundingClientRect: () => rect,
});

const svgIcon = (parent, rect = { x: 24, y: 10, width: 16, height: 16 }) => {
  const path = element('path', {}, { fill: 'rgb(255, 255, 255)', stroke: 'none' }, rect, [], { d: 'm5 12 4 4L19 6' });
  const svg = element('svg', { vooId: 'icon' }, {}, rect, [path], { viewBox: '0 0 24 24' });
  path.parentElement = svg;
  if (parent) { svg.parentElement = parent; parent.children = [svg]; parent.childNodes = [svg]; }
  return svg;
};

const document = (body) => ({
  body,
  defaultView: { getComputedStyle: (el) => el.css },
  createRange: () => ({ selectNodeContents() {}, getClientRects: () => [], getBoundingClientRect: () => null }),
});

it('reserves the SVG viewport box in Auto Layout instead of a single path tight bounds', () => {
  const button = element('BUTTON', { vooId: 'cta' }, {
    display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px',
    backgroundColor: '#111111', paddingTop: '10px', paddingRight: '16px', paddingBottom: '10px', paddingLeft: '16px',
  }, { x: 0, y: 0, width: 160, height: 40 });
  svgIcon(button);
  const nodes = htmlToNodes(document(button));

  // m5 12 4 4L19 6 is 14×10 in a 24 viewBox: the tight path box is 9.33×6.67 at 16px.
  const iconFrame = nodes.find((n) => n.key === 'icon');
  expect(iconFrame).toMatchObject({
    type: 'frame', parentKey: 'cta', width: 16, height: 16, layoutWidth: 'fixed', layoutHeight: 'fixed',
  });
  expect(iconFrame.autoLayout).toBeUndefined();
  const paths = nodes.filter((n) => n.type === 'path');
  expect(paths).toHaveLength(1);
  expect(paths[0]).toMatchObject({ parentKey: 'icon', layoutPosition: 'absolute' });
  const xs = paths[0].points.map((p) => p.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(16);
});

it('keeps a root SVG (no layout parent) as bare editable paths', () => {
  const svg = svgIcon(null, { x: 100, y: 50, width: 20, height: 20 });
  const nodes = htmlToNodes(document(svg));
  expect(nodes).toHaveLength(1);
  expect(nodes[0]).toMatchObject({ type: 'path' });
  expect(nodes[0].parentKey).toBeUndefined();
});
