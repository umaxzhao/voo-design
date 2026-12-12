import { expect, it } from 'vitest';
import { htmlToNodes } from '../../../src/canvas/agent/html_pipeline/html_to_nodes.js';

const baseStyle = {
  opacity: '1', visibility: 'visible', display: 'block', backgroundColor: 'transparent',
  backgroundImage: 'none', borderWidth: '0px', borderRadius: '0px', fontFamily: 'Inter',
  fontSize: '16px', fontWeight: '400', color: 'rgb(0, 0, 0)', letterSpacing: '0px',
  lineHeight: '24px', textAlign: 'left', whiteSpace: 'normal',
  paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px',
  fill: 'none', stroke: 'none', strokeWidth: '0', fillOpacity: '1', strokeOpacity: '1',
};

const element = (tagName, dataset, css, rect, children = []) => ({
  nodeType: 1, tagName, dataset, css: { ...baseStyle, ...css }, children, childNodes: children,
  getAttribute: () => null,
  getBoundingClientRect: () => rect,
});

it('maps w-full to a fill width so a full-width button is not hugged to its label', () => {
  const parent = element('SECTION', { vooId: 'purchase' }, { display: 'flex', flexDirection: 'column', gap: '20px' }, { x: 32, y: 500, width: 576, height: 120 });
  const full = element('BUTTON', { vooId: 'add-to-bag' }, { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', paddingTop: '16px', paddingRight: '24px', paddingBottom: '16px', paddingLeft: '24px', backgroundColor: '#DFFF64' }, { x: 32, y: 500, width: 576, height: 56 });
  full.className = 'inline-flex items-center justify-center shrink-0 w-full rounded-xl px-6 py-4';
  const label = element('SPAN', { vooId: 'bag-label' }, { display: 'inline' }, { x: 250, y: 516, width: 90, height: 24 });
  label.parentElement = full; full.children = [label]; full.childNodes = [label];

  const hug = element('BUTTON', { vooId: 'icon-button' }, { display: 'inline-flex', alignItems: 'center' }, { x: 32, y: 576, width: 44, height: 44 }, [{ nodeType: 3, textContent: 'Go', css: { ...baseStyle } }]);
  hug.className = 'inline-flex items-center justify-center';

  parent.children = [full, hug]; parent.childNodes = [full, hug];
  full.parentElement = parent; hug.parentElement = parent;
  const doc = {
    body: parent,
    defaultView: { getComputedStyle: (el) => el.css },
    createRange: () => ({ selectNodeContents() {}, getClientRects: () => [], getBoundingClientRect: () => null }),
  };

  const nodes = htmlToNodes(doc);
  const fullNode = nodes.find((n) => n.key === 'add-to-bag');
  const hugNode = nodes.find((n) => n.key === 'icon-button');
  expect(fullNode.layoutWidth).toBe('fill');
  expect(fullNode.autoLayout.widthMode).toBe('fixed');
  expect(hugNode.layoutWidth).toBe('hug');
  expect(hugNode.autoLayout.widthMode).toBe('hug');
});
