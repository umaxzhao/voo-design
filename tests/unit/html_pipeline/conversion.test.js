import { expect, it } from 'vitest';
import { htmlToNodes } from '../../../src/canvas/agent/html_pipeline/html_to_nodes.js';
it('converts measured DOM geometry with native line height, gradients and hidden filtering', () => {
  const rect = { x: 10, y: 20, width: 120, height: 40 };
  const style = { display: 'block', visibility: 'visible', opacity: '1', backgroundColor: 'transparent', backgroundImage: 'none', borderWidth: '0px', borderRadius: '0px', fontFamily: 'Arial', fontSize: '20px', fontWeight: '700', color: 'rgb(1, 2, 3)', letterSpacing: '2px', lineHeight: '30px', textAlign: 'center', whiteSpace: 'normal' };
  const text = { nodeType: 3, textContent: 'Hello  world' };
  const element = (tagName, dataset, css, childNodes = []) => ({ nodeType: 1, tagName, dataset, css: { ...style, ...css }, childNodes, children: childNodes.filter(n => n.nodeType === 1), getAttribute: () => null, getBoundingClientRect: () => rect });
  const headline = element('H1', { vooId: 'headline' }, {}, [text]);
  const hidden = element('DIV', {}, { display: 'none' }, [{ nodeType: 3, textContent: 'Hidden' }]);
  const body = element('BODY', { vooId: 'body' }, { backgroundImage: 'linear-gradient(red, blue)' }, [headline, hidden]);
  headline.parentElement = body; hidden.parentElement = body;
  const doc = { body, defaultView: { getComputedStyle: el => el.css }, createRange: () => ({ selectNodeContents() {}, getClientRects: () => [rect], getBoundingClientRect: () => rect }) };
  const nodes = htmlToNodes(doc, { x: 5, y: 6 });
  expect(nodes[0]).toMatchObject({ key: 'body', type: 'rect', fill: 'linear-gradient(#ff0000ff, #0000ffff)', x: 15, y: 26 });
  expect(nodes[1]).toMatchObject({ key: 'headline/text:0', type: 'text', fontSize: 20, lineHeight: 1.5, text: 'Hello world', letterSpacing: 2, align: 'center' });
  expect(nodes).toHaveLength(2);
});

it('imports UI flex and grid containers as nested native Auto Layout frames', () => {
  const makeElement = (tagName, id, rect, css = {}, children = []) => ({
    nodeType: 1,
    tagName,
    dataset: { vooId: id },
    css: { opacity: '1', backgroundColor: 'transparent', ...css },
    childNodes: children,
    children: children.filter((child) => child.nodeType === 1),
    getAttribute: () => null,
    getBoundingClientRect: () => rect,
  });
  const button = makeElement('BUTTON', 'primary-action', { x: 16, y: 16, width: 120, height: 40 });
  const nav = makeElement('NAV', 'navigation', { x: 0, y: 0, width: 320, height: 56 }, {
    display: 'flex', flexDirection: 'row', gap: '12px', paddingLeft: '16px',
    alignItems: 'center', justifyContent: 'space-between',
  }, [button]);
  const card = makeElement('ARTICLE', 'feature-card', { x: 0, y: 72, width: 320, height: 160 }, {
    display: 'grid', gap: '16px', padding: '20px', paddingTop: '20px',
    paddingRight: '20px', paddingBottom: '20px', paddingLeft: '20px',
  });
  const page = makeElement('MAIN', 'page-content', { x: 0, y: 0, width: 360, height: 260 }, {
    display: 'flex', flexDirection: 'column', gap: '16px',
  }, [nav, card]);
  nav.parentElement = page;
  card.parentElement = page;
  button.parentElement = nav;
  const doc = {
    body: page,
    defaultView: { getComputedStyle: (element) => element.css },
    createRange: () => ({ getClientRects: () => [], getBoundingClientRect: () => null }),
  };

  const nodes = htmlToNodes(doc);
  expect(nodes.find((node) => node.key === 'page-content')).toMatchObject({
    type: 'frame',
    autoLayout: { direction: 'vertical', gap: 16, wrap: false },
  });
  expect(nodes.find((node) => node.key === 'navigation')).toMatchObject({
    type: 'frame',
    parentKey: 'page-content',
    autoLayout: { direction: 'horizontal', gap: 12, padding: { left: 16 }, justifyContent: 'space-between' },
  });
  expect(nodes.find((node) => node.key === 'feature-card')).toMatchObject({
    type: 'frame',
    parentKey: 'page-content',
    autoLayout: { direction: 'horizontal', wrap: true, gap: 16, padding: { top: 20, right: 20, bottom: 20, left: 20 } },
  });
});

it('adds the border width to Auto Layout padding so content keeps its CSS offset', () => {
  const makeElement = (tagName, id, rect, css = {}, children = []) => ({
    nodeType: 1, tagName, dataset: { vooId: id }, css: { opacity: '1', backgroundColor: 'transparent', ...css },
    childNodes: children, children: children.filter((child) => child.nodeType === 1),
    getAttribute: () => null, getBoundingClientRect: () => rect,
  });
  const child = makeElement('SPAN', 'label', { x: 17, y: 17, width: 60, height: 20 });
  const panel = makeElement('SECTION', 'panel', { x: 0, y: 0, width: 320, height: 200 }, {
    display: 'flex', flexDirection: 'column', padding: '16px',
    paddingTop: '16px', paddingRight: '16px', paddingBottom: '16px', paddingLeft: '16px',
    borderWidth: '1px', borderStyle: 'solid', borderColor: 'rgb(65, 72, 64)',
  }, [child]);
  child.parentElement = panel;
  const doc = {
    body: panel,
    defaultView: { getComputedStyle: (element) => element.css },
    createRange: () => ({ getClientRects: () => [], getBoundingClientRect: () => null }),
  };
  expect(htmlToNodes(doc).find((node) => node.key === 'panel')).toMatchObject({
    strokeWidth: 1,
    autoLayout: { padding: { top: 17, right: 17, bottom: 17, left: 17 } },
  });
});

function fixture({ css = {}, children, rect = { x: 10.4, y: 20.6, width: 120.3, height: 40 }, textRect = { x: 14.2, y: 24.4, width: 80.2, height: 20 }, rects } = {}) {
  const element = (tagName, id, overrides = {}, childNodes = []) => ({
    nodeType: 1, tagName, dataset: { vooId: id },
    css: { opacity: '1', backgroundColor: 'transparent', fontSize: '16px', lineHeight: '24px', color: 'white', ...overrides },
    childNodes, children: childNodes.filter(c => c.nodeType === 1),
    getAttribute: () => null, getBoundingClientRect: () => rect,
  });
  const body = element('BUTTON', 'button', css, children || [{ nodeType: 3, textContent: 'Get started' }]);
  const doc = { body, defaultView: { getComputedStyle: el => el.css }, createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => textRect, getClientRects: () => rects || [textRect] }) };
  return { doc, element };
}
it('keeps single-line labels unwrapped and uses the measured line box without centering button text twice', () => {
  const { doc } = fixture();
  expect(htmlToNodes(doc)[0]).toMatchObject({ text: 'Get started', boxWidth: 0, width: 80.2, height: 24, x: 14.2, y: 22.4 });
});
it('keeps parent direct text separate from inline descendants with DOM line height', () => {
  const { doc, element } = fixture({ css: { paddingLeft: '4px', paddingRight: '4px' }, textRect: { x: 14, y: 24, width: 100.7, height: 48 }, rects: [{ x: 14, y: 24, width: 100, height: 20 }, { x: 14, y: 48, width: 80, height: 20 }] });
  const span = element('SPAN', 'inline', {}, [{ nodeType: 3, textContent: 'shared orbit' }]);
  doc.body.childNodes = [{ nodeType: 3, textContent: 'One ' }, span]; doc.body.children = [span];
  const nodes = htmlToNodes(doc);
  expect(nodes).toHaveLength(2);
  expect(nodes.map(n => n.text)).toEqual(['One', 'shared orbit']);
  expect(nodes[0]).toMatchObject({ boxWidth: 112.3, width: 112.3, lineHeight: 1.5 });
});
it('preserves translucent radial and linear fills and skips invisible or unsupported decorations', () => {
  for (const backgroundImage of ['radial-gradient(rgba(255,255,255,0.1), transparent)', 'linear-gradient(rgba(255,255,255,0.2), rgba(255,255,255,0))']) {
    const { doc } = fixture({ css: { backgroundImage } });
    expect(htmlToNodes(doc)[0].fill).toBe(backgroundImage.startsWith('radial') ? 'radial-gradient(#ffffff1a, #00000000)' : 'linear-gradient(#ffffff33, #ffffff00)');
    for (const css of [{ opacity: '0.0' }, { visibility: 'hidden' }]) {
      Object.assign(doc.body.css, css); expect(htmlToNodes(doc)).toEqual([]);
      Object.assign(doc.body.css, { opacity: '1', visibility: 'visible' });
    }
    doc.body.css.filter = 'blur(30px)';
    expect(htmlToNodes(doc).every(n => n.type === 'text')).toBe(true);
  }
  const { doc } = fixture({ css: { backgroundColor: 'rgba(255, 255, 255, 0.0)' } });
  expect(htmlToNodes(doc)).toHaveLength(1);
});
it('applies background-clip text gradients without emitting a covering rectangle', () => {
  const gradient = 'linear-gradient(white, rgba(255,255,255,0.5))';
  const { doc } = fixture({ css: { backgroundImage: gradient, backgroundClip: 'text', color: 'transparent', backgroundColor: 'white' } });
  expect(htmlToNodes(doc)).toEqual([expect.objectContaining({ type: 'text', fill: 'linear-gradient(#ffffffff, #ffffff80)' })]);
});

// The dynamic imports below pull in render_text_node.js, which costs over a
// second to transform on a cold worker. Under the full suite's parallel load
// that exceeds the 5 s default even though the test body runs in milliseconds.
it('preserves fractional content width and removes multiline leading before the first baseline', { timeout: 30_000 }, async () => {
  const { layoutTextLines, measureText } = await import('../../../src/canvas/editor/text_metrics.js');
  const { paintTextBody } = await import('../../../src/canvas/editor/render_text_node.js');
  const { doc } = fixture({
    css: { display: 'block', fontSize: '18px', lineHeight: '30px', paddingLeft: '12px', paddingRight: '12px', borderLeftWidth: '1px', borderRightWidth: '1px' },
    rect: { x: 24, y: 24, width: 260.25, height: 146 },
    textRect: { x: 37, y: 42, width: 231.8, height: 110 },
    rects: [0, 1, 2, 3].map(i => ({ x: 37, y: 42 + i * 30, width: 231.8, height: 20 })),
    children: [{ nodeType: 3, textContent: 'alpha beta gamma delta' }],
  });
  const [node] = htmlToNodes(doc);
  expect(node).toMatchObject({ x: 37, y: 37, height: 120, width: 234.25, boxWidth: 234.25, lineHeight: 30 / 18 });
  const painted = [];
  const ctx = { save() {}, restore() {}, measureText: text => ({ width: text.length * 16.7, fontBoundingBoxAscent: 16, fontBoundingBoxDescent: 4 }), fillText: (...args) => painted.push(args) };
  expect(layoutTextLines(ctx, node)).toEqual(['alpha beta', 'gamma delta']);
  expect(measureText(ctx, node).height).toBe(60);
  paintTextBody(ctx, node);
  expect(painted.map(args => args[2])).toEqual([58, 88]);
  // Widening the box by the old four-pixel allowance changes the break.
  ctx.measureText = text => ({ width: text === 'alpha beta gamma' ? 236 : text.length * 10 });
  expect(layoutTextLines(ctx, node)[0]).toBe('alpha beta');
});

it('uses an inline text fragment’s containing block width for wrapping', () => {
  const { doc, element } = fixture({ css: { display: 'block', paddingLeft: '3px', paddingRight: '5px' },
    textRect: { x: 14, y: 24, width: 80, height: 44 },
    rects: [{ x: 14, y: 24, width: 80, height: 20 }, { x: 14, y: 48, width: 60, height: 20 }] });
  const span = element('SPAN', 'inline', { display: 'inline' }, [{ nodeType: 3, textContent: 'wrapped words' }]);
  span.getBoundingClientRect = () => ({ x: 14, y: 24, width: 80, height: 44 });
  span.parentElement = doc.body;
  doc.body.childNodes = [span]; doc.body.children = [span];
  expect(htmlToNodes(doc)[0].boxWidth).toBe(112.3);
});

it('preserves flex-centered single-line text using its Range rather than the container center', () => {
  const { doc } = fixture({
    css: { display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: '24px' },
    rect: { x: 0, y: 0, width: 200, height: 100 },
    textRect: { x: 60, y: 41.5, width: 80, height: 17 },
  });
  doc.body.tagName = 'DIV';
  const nodes = htmlToNodes(doc);
  expect(nodes[0]).toMatchObject({ type: 'frame', x: 0, y: 0, height: 100 });
  expect(nodes.find(n => n.type === 'text')).toMatchObject({ parentKey: 'button', x: 60, y: 38, height: 24, boxWidth: 0 });
  // Asymmetric button padding can put the label off the border-box center.
  doc.body.tagName = 'BUTTON';
  doc.body.css.paddingTop = '20px';
  expect(htmlToNodes(doc).find(n => n.type === 'text')).toMatchObject({ y: 38, height: 24 });
});

it('keeps absolute text geometry and positioning inside a flex frame', () => {
  const { doc, element } = fixture({ css: { display: 'flex' } });
  const label = element('SPAN', 'overlay', { position: 'absolute', lineHeight: '24px', color: 'white' }, [{ nodeType: 3, textContent: 'Overlay' }]);
  doc.body.childNodes = [label]; doc.body.children = [label]; label.parentElement = doc.body;
  expect(htmlToNodes(doc).find(n => n.type === 'text')).toMatchObject({ parentKey: 'button', layoutPosition: 'absolute', x: 14.2, y: 22.4, height: 24, boxWidth: 0 });
});

it('ignores sentinel data-image-prompt="none" and container wrappers while preserving leaf photo slots', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'column' }, rect: { x: 0, y: 0, width: 1440, height: 2400 } });
  const rootWrap = element('DIV', 'page-root', { display: 'flex', flexDirection: 'column', backgroundColor: 'rgb(244, 239, 230)' });
  rootWrap.dataset.imagePrompt = 'none';
  rootWrap.getBoundingClientRect = () => ({ x: 0, y: 0, width: 1440, height: 2400 });
  const leafPhoto = element('DIV', 'hero-photo', { display: 'block' });
  leafPhoto.dataset.imagePrompt = 'Warm analog Kyoto jazz bar turntable in tungsten light';
  leafPhoto.getBoundingClientRect = () => ({ x: 0, y: 0, width: 1440, height: 760 });
  const nonLeafPhoto = element('DIV', 'bad-wrapper', { display: 'flex' });
  nonLeafPhoto.dataset.imagePrompt = 'Should be ignored because it has child elements';
  nonLeafPhoto.getBoundingClientRect = () => ({ x: 0, y: 760, width: 1440, height: 400 });
  const inner = element('DIV', 'inner-child', { display: 'block', backgroundColor: 'rgb(20, 20, 20)' });
  inner.getBoundingClientRect = () => ({ x: 40, y: 800, width: 200, height: 100 });
  nonLeafPhoto.children = [inner]; nonLeafPhoto.childNodes = [inner]; inner.parentElement = nonLeafPhoto;
  rootWrap.children = [leafPhoto, nonLeafPhoto]; rootWrap.childNodes = [leafPhoto, nonLeafPhoto];
  leafPhoto.parentElement = rootWrap; nonLeafPhoto.parentElement = rootWrap;
  doc.body.children = [rootWrap]; doc.body.childNodes = [rootWrap]; rootWrap.parentElement = doc.body;
  const nodes = htmlToNodes(doc);
  expect(nodes.filter(n => n.imagePrompt).map(n => n.name)).toEqual(['hero-photo']);
});

it('keeps normal Auto Layout sections hug-sized and fixes height only when anchoring absolute overlays', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'column' }, rect: { x: 0, y: 0, width: 1440, height: 1600 } });
  const flowSec = element('SECTION', 'flow-sec', { display: 'flex', flexDirection: 'column' });
  flowSec.getBoundingClientRect = () => ({ x: 0, y: 0, width: 1440, height: 500 });
  const flowChild = element('DIV', 'c1', { display: 'block', backgroundColor: 'rgb(240, 240, 240)' });
  flowChild.getBoundingClientRect = () => ({ x: 64, y: 64, width: 400, height: 120 });
  flowSec.children = [flowChild]; flowSec.childNodes = [flowChild]; flowChild.parentElement = flowSec;

  const heroSec = element('SECTION', 'hero-sec', { display: 'flex', position: 'relative' });
  heroSec.getBoundingClientRect = () => ({ x: 0, y: 500, width: 1440, height: 800 });
  const bg = element('DIV', 'hero-bg', { position: 'absolute', display: 'block' });
  bg.dataset.imagePrompt = 'Full bleed studio hardware photograph';
  bg.getBoundingClientRect = () => ({ x: 0, y: 500, width: 1440, height: 800 });
  heroSec.children = [bg]; heroSec.childNodes = [bg]; bg.parentElement = heroSec;

  doc.body.children = [flowSec, heroSec]; doc.body.childNodes = [flowSec, heroSec];
  flowSec.parentElement = doc.body; heroSec.parentElement = doc.body;
  const nodes = htmlToNodes(doc);
  const flowNode = nodes.find(n => n.name === 'flow-sec');
  const heroNode = nodes.find(n => n.name === 'hero-sec');
  expect(flowNode.layoutHeight).toBe('hug');
  expect(flowNode.autoLayout.heightMode).toBe('hug');
  expect(heroNode.layoutHeight).toBe('fixed');
});

it('preserves explicit fixed width on flex-row column wrappers while keeping buttons hug-sized', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'row', gap: '24px' }, rect: { x: 0, y: 0, width: 1200, height: 60 } });
  const col = element('DIV', 'col-director', { display: 'flex', alignItems: 'center', flexShrink: '0', width: '160px' });
  col.className = 'flex items-center shrink-0 w-[160px]';
  col.getBoundingClientRect = () => ({ x: 0, y: 0, width: 160, height: 40 });
  const btn = element('BUTTON', 'row-cta', { display: 'inline-flex', alignItems: 'center', flexShrink: '0', backgroundColor: 'rgb(17, 17, 17)' }, [{ nodeType: 3, textContent: '查看全部' }]);
  btn.className = 'inline-flex items-center shrink-0 px-6 py-2.5';
  btn.getBoundingClientRect = () => ({ x: 200, y: 0, width: 110, height: 40 });
  doc.body.children = [col, btn]; doc.body.childNodes = [col, btn];
  col.parentElement = doc.body; btn.parentElement = doc.body;
  const nodes = htmlToNodes(doc);
  const colNode = nodes.find(n => n.name === 'col-director');
  const btnNode = nodes.find(n => n.name === 'row-cta');
  expect(colNode.layoutWidth).toBe('fixed');
  expect(colNode.autoLayout.widthMode).toBe('fixed');
  expect(btnNode.layoutWidth).toBe('hug');
  expect(btnNode.autoLayout.widthMode).toBe('hug');
  expect(btnNode.autoLayout.heightMode).toBe('hug');
});

it('keeps single-line text in Auto Width (boxWidth 0 + layoutWidth hug) even when inside w-full / flex-1 elements', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'column', gap: '12px' }, rect: { x: 0, y: 0, width: 800, height: 200 } });
  const heading = element('H1', 'hero-h1', { display: 'block', width: '100%', flexGrow: '1', fontSize: '48px', lineHeight: '52px', color: 'rgb(255, 255, 255)' }, [{ nodeType: 3, textContent: '深渊纪' }]);
  heading.getBoundingClientRect = () => ({ x: 0, y: 0, width: 800, height: 52 });
  doc.body.children = [heading];
  doc.body.childNodes = [heading];
  heading.parentElement = doc.body;
  doc.createRange = () => ({
    selectNodeContents() {},
    getClientRects: () => [{ x: 0, y: 0, width: 150, height: 52 }],
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 150, height: 52 }),
  });
  const nodes = htmlToNodes(doc);
  const textNode = nodes.find(n => n.type === 'text');
  expect(textNode.boxWidth).toBe(0);
  expect(textNode.layoutWidth).toBe('hug');
  expect(textNode.layoutHeight).toBe('hug');
});

it('emits positioned children in CSS z-index paint order so z-10 hero text renders above z-0 background photo', () => {
  const { doc, element } = fixture({ css: { display: 'flex', position: 'relative' }, rect: { x: 0, y: 0, width: 1440, height: 600 } });
  const content = element('DIV', 'hero-fg', { position: 'relative', zIndex: '10', display: 'flex' }, []);
  content.getBoundingClientRect = () => ({ x: 80, y: 200, width: 600, height: 120 });
  const bg = element('DIV', 'hero-bg', { position: 'absolute', zIndex: '0', display: 'block' }, []);
  bg.dataset.imagePrompt = 'Sunlit Lisbon pottery studio interior';
  bg.getBoundingClientRect = () => ({ x: 0, y: 0, width: 1440, height: 600 });
  // Photo appears AFTER text in DOM order, but has lower z-index
  doc.body.children = [content, bg];
  doc.body.childNodes = [content, bg];
  content.parentElement = doc.body;
  bg.parentElement = doc.body;
  const nodes = htmlToNodes(doc);
  const bgIdx = nodes.findIndex((n) => n.name === 'hero-bg');
  const fgIdx = nodes.findIndex((n) => n.name === 'hero-fg');
  expect(bgIdx).toBeGreaterThanOrEqual(0);
  expect(fgIdx).toBeGreaterThan(bgIdx);
});

it('appends modern CJK fallbacks to serif, sans, and mono stacks so Windows never falls back to SimSun', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'column' }, rect: { x: 0, y: 0, width: 800, height: 300 } });
  const serifEl = element('H1', 't-serif', { fontFamily: '"Playfair Display", Georgia, serif', fontSize: '48px', lineHeight: '52px', color: 'rgb(0,0,0)' }, [{ nodeType: 3, textContent: '手工陶艺' }]);
  const sansEl = element('P', 't-sans', { fontFamily: '"Inter", sans-serif', fontSize: '16px', lineHeight: '24px', color: 'rgb(0,0,0)' }, [{ nodeType: 3, textContent: '便携合成器' }]);
  const monoEl = element('SPAN', 't-mono', { fontFamily: '"JetBrains Mono", monospace', fontSize: '12px', lineHeight: '16px', color: 'rgb(0,0,0)' }, [{ nodeType: 3, textContent: '型号 01' }]);
  for (const el of [serifEl, sansEl, monoEl]) {
    el.getBoundingClientRect = () => ({ x: 0, y: 0, width: 200, height: 40 });
    el.parentElement = doc.body;
  }
  doc.body.children = [serifEl, sansEl, monoEl];
  doc.body.childNodes = [serifEl, sansEl, monoEl];
  doc.createRange = () => ({
    selectNodeContents() {},
    getClientRects: () => [{ x: 0, y: 0, width: 120, height: 32 }],
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 120, height: 32 }),
  });
  const nodes = htmlToNodes(doc).filter(n => n.type === 'text');
  expect(nodes.find(n => n.text === '手工陶艺').fontFamily).toContain('"Noto Serif SC"');
  expect(nodes.find(n => n.text === '便携合成器').fontFamily).toContain('"Source Han Sans CN"');
  const monoFont = nodes.find(n => n.text === '型号 01').fontFamily;
  expect(monoFont).toContain('"Source Han Sans CN"');
  expect(monoFont.indexOf('"Source Han Sans CN"')).toBeLessThan(monoFont.lastIndexOf('monospace'));
});

it('rescues data-image-prompt photo slots that wrap only a short dummy placeholder label and drops the label text', () => {
  const { doc, element } = fixture({ css: { display: 'flex' }, rect: { x: 0, y: 0, width: 800, height: 600 } });
  const slot = element('DIV', 'atelier-photo', { display: 'flex', alignItems: 'center', justifyContent: 'center' }, []);
  slot.dataset.imagePrompt = 'Sunlit Lisbon ceramic pottery studio interior, natural daylight, no text';
  slot.getBoundingClientRect = () => ({ x: 0, y: 0, width: 720, height: 500 });
  const innerWrap = element('DIV', 'slot-wrap', { display: 'block', backgroundColor: 'rgba(0, 0, 0, 0)' }, []);
  const label = element('P', 'slot-label', { display: 'block', backgroundColor: 'rgba(0, 0, 0, 0)', fontSize: '14px', color: 'rgb(255,255,255)' }, [{ nodeType: 3, textContent: '工作室实景照片' }]);
  innerWrap.children = [label]; innerWrap.childNodes = [label]; label.parentElement = innerWrap;
  slot.children = [innerWrap]; slot.childNodes = [innerWrap]; innerWrap.parentElement = slot;
  doc.body.children = [slot]; doc.body.childNodes = [slot]; slot.parentElement = doc.body;
  const nodes = htmlToNodes(doc);
  expect(nodes.filter(n => n.imagePrompt).map(n => n.name)).toEqual(['atelier-photo']);
  expect(nodes.filter(n => n.type === 'text')).toEqual([]);
});

it('keeps vertical block stacks with vertical child margins as Auto Layout and pins non-AutoLayout grid frames fixed height', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'column' }, rect: { x: 0, y: 0, width: 1200, height: 600 } });
  const stack = element('DIV', 'sched-item', { display: 'block', flexGrow: '1' }, []);
  stack.getBoundingClientRect = () => ({ x: 100, y: 0, width: 600, height: 60 });
  const h3 = element('H3', 'sched-title', { display: 'block', marginBottom: '8px', fontSize: '20px', lineHeight: '28px', color: 'rgb(0,0,0)' }, [{ nodeType: 3, textContent: '开幕式' }]);
  h3.getBoundingClientRect = () => ({ x: 100, y: 0, width: 600, height: 28 });
  const p = element('P', 'sched-sub', { display: 'block', fontSize: '14px', lineHeight: '24px', color: 'rgb(80,80,80)' }, [{ nodeType: 3, textContent: '主展厅' }]);
  p.getBoundingClientRect = () => ({ x: 100, y: 36, width: 600, height: 24 });
  stack.children = [h3, p]; stack.childNodes = [h3, p]; h3.parentElement = stack; p.parentElement = stack;

  const grid = element('DIV', 'two-col', { display: 'grid' }, []);
  grid.getBoundingClientRect = () => ({ x: 0, y: 100, width: 1200, height: 480 });
  const g1 = element('DIV', 'g1', { display: 'block', backgroundColor: 'rgb(200,200,200)' }, []);
  g1.getBoundingClientRect = () => ({ x: 0, y: 100, width: 580, height: 480 });
  const g2 = element('DIV', 'g2', { display: 'block', backgroundColor: 'rgb(180,180,180)' }, []);
  g2.getBoundingClientRect = () => ({ x: 620, y: 100, width: 580, height: 480 });
  grid.children = [g1, g2]; grid.childNodes = [g1, g2]; g1.parentElement = grid; g2.parentElement = grid;

  doc.body.children = [stack, grid]; doc.body.childNodes = [stack, grid]; stack.parentElement = doc.body; grid.parentElement = doc.body;
  doc.createRange = () => ({
    selectNodeContents() {},
    getClientRects: () => [{ x: 100, y: 0, width: 80, height: 24 }],
    getBoundingClientRect: () => ({ x: 100, y: 0, width: 80, height: 24 }),
  });
  const nodes = htmlToNodes(doc);
  const stackNode = nodes.find(n => n.name === 'sched-item');
  const gridNode = nodes.find(n => n.name === 'two-col');
  expect(stackNode.autoLayout).toMatchObject({ direction: 'vertical', gap: 8, heightMode: 'hug' });
  expect(gridNode.autoLayout).toBeUndefined();
  expect(gridNode.layoutHeight).toBe('fixed');
});

it('sets heightMode hug on vertical text columns and attaches directional borders as absolute children (never polluting parent flex rows)', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'row', gap: '40px' }, rect: { x: 0, y: 0, width: 1200, height: 220 } });
  const storeCol = element('DIV', 'store-1', {
    display: 'flex', flexDirection: 'column', gap: '12px', flexGrow: '1',
    borderTopWidth: '2px', borderTopStyle: 'solid', borderTopColor: 'rgb(26, 26, 26)',
    borderRightWidth: '0px', borderBottomWidth: '0px', borderLeftWidth: '0px', paddingTop: '20px',
  }, []);
  storeCol.className = 'flex flex-col gap-3 flex-1 border-t-2 border-[#1A1A1A] pt-5';
  storeCol.getBoundingClientRect = () => ({ x: 0, y: 0, width: 280, height: 180 });
  const label = element('SPAN', 'store-1-name', { display: 'block', fontSize: '18px', lineHeight: '24px', color: 'rgb(26,26,26)' }, [{ nodeType: 3, textContent: '巨鹿路旗舰店' }]);
  label.getBoundingClientRect = () => ({ x: 0, y: 20, width: 120, height: 24 });
  storeCol.children = [label]; storeCol.childNodes = [label]; label.parentElement = storeCol;

  const photoBox = element('DIV', 'crate-photo', { display: 'flex' }, []);
  photoBox.className = 'w-[58%] h-[520px] shrink-0';
  photoBox.getBoundingClientRect = () => ({ x: 320, y: 0, width: 700, height: 520 });

  doc.body.children = [storeCol, photoBox]; doc.body.childNodes = [storeCol, photoBox];
  storeCol.parentElement = doc.body; photoBox.parentElement = doc.body;
  doc.createRange = () => ({
    selectNodeContents() {},
    getClientRects: () => [{ x: 0, y: 20, width: 108, height: 24 }],
    getBoundingClientRect: () => ({ x: 0, y: 20, width: 108, height: 24 }),
  });

  const nodes = htmlToNodes(doc);
  const storeNode = nodes.find(n => n.name === 'store-1');
  const borderRect = nodes.find(n => n.key === 'store-1/border:0');
  const photoNode = nodes.find(n => n.name === 'crate-photo');
  expect(storeNode.autoLayout).toMatchObject({ direction: 'vertical', heightMode: 'hug', widthMode: 'fixed' });
  expect(borderRect).toMatchObject({ parentKey: 'store-1', layoutPosition: 'absolute', width: 280, height: 2 });
  expect(photoNode.autoLayout.heightMode).toBe('fixed');
});

it('gives transparent data-image-prompt slots visible placeholder fillOpacity 1 instead of 0', () => {
  const { doc, element } = fixture({ css: { display: 'block' }, rect: { x: 0, y: 0, width: 700, height: 520 } });
  const slot = element('DIV', 'crate-img', { display: 'block', backgroundColor: 'rgba(0, 0, 0, 0)' }, []);
  slot.dataset.imagePrompt = 'Vintage wooden crate filled with bright colorful retro soda bottles, studio light';
  slot.getBoundingClientRect = () => ({ x: 0, y: 0, width: 700, height: 520 });
  doc.body.children = [slot]; doc.body.childNodes = [slot]; slot.parentElement = doc.body;
  const nodes = htmlToNodes(doc);
  const slotNode = nodes.find(n => n.name === 'crate-img');
  expect(slotNode).toMatchObject({ fill: '#E5E7EB', fillOpacity: 1 });
});

it('sets widthMode hug on nested horizontal flex groups inside a justify-between nav/footer bar so trailing items never clip', () => {
  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'row', justifyContent: 'space-between' }, rect: { x: 0, y: 0, width: 1440, height: 64 } });
  const navGroup = element('DIV', 'nav-chapters', { display: 'flex', flexDirection: 'row', gap: '24px', alignItems: 'center' }, []);
  navGroup.getBoundingClientRect = () => ({ x: 520, y: 20, width: 220, height: 24 });
  const item = element('SPAN', 'nav-ch6', { display: 'inline', fontSize: '12px', lineHeight: '16px', color: 'rgb(200,200,200)' }, [{ nodeType: 3, textContent: 'VI' }]);
  item.getBoundingClientRect = () => ({ x: 720, y: 24, width: 20, height: 16 });
  navGroup.children = [item]; navGroup.childNodes = [item]; item.parentElement = navGroup;
  doc.body.tagName = 'NAV';
  doc.body.children = [navGroup]; doc.body.childNodes = [navGroup]; navGroup.parentElement = doc.body;
  doc.createRange = () => ({
    selectNodeContents() {},
    getClientRects: () => [{ x: 720, y: 24, width: 20, height: 16 }],
    getBoundingClientRect: () => ({ x: 720, y: 24, width: 20, height: 16 }),
  });
  const nodes = htmlToNodes(doc);
  expect(nodes.find(n => n.key === 'button').autoLayout.widthMode).toBe('fixed');
  expect(nodes.find(n => n.name === 'nav-chapters').autoLayout.widthMode).toBe('hug');
});

it('expands sole h-full image slots inside min-h containers and preserves -webkit-text-stroke on outlined wordmarks', async () => {
  const { expandLucideIcons } = await import('../../../src/canvas/agent/html_pipeline/lucide.js');
  expect(expandLucideIcons('<i data-lucide="coffee"></i><i data-lucide="shopping-bag"></i><i data-lucide="quote"></i>')).toContain('<svg');

  const { doc, element } = fixture({ css: { display: 'flex', flexDirection: 'column' }, rect: { x: 0, y: 0, width: 1440, height: 1000 } });
  const heroWrap = element('DIV', 'hero-image-container', { display: 'block', paddingTop: '0px', paddingLeft: '0px', paddingRight: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderLeftWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px' }, []);
  heroWrap.className = 'w-[60%] min-h-[680px] rounded-[12px] overflow-hidden';
  heroWrap.getBoundingClientRect = () => ({ x: 592, y: 186, width: 774, height: 680 });
  const slot = element('DIV', 'hero-photo-slot', { display: 'block', height: '100%' }, []);
  slot.className = 'w-full h-full';
  slot.dataset.imagePrompt = 'Sun-dappled Lisbon terracotta bowls';
  slot.getBoundingClientRect = () => ({ x: 592, y: 186, width: 774, height: 120 });
  heroWrap.children = [slot]; heroWrap.childNodes = [slot]; slot.parentElement = heroWrap;

  const wordmark = element('H1', 'footer-wordmark', {
    display: 'block', fontSize: '140px', lineHeight: '112px', color: 'rgba(0, 0, 0, 0)',
    webkitTextStrokeWidth: '2px', webkitTextStrokeColor: 'rgb(26, 26, 46)',
  }, [{ nodeType: 3, textContent: 'POP弹' }]);
  wordmark.getBoundingClientRect = () => ({ x: 64, y: 800, width: 500, height: 112 });

  doc.body.children = [heroWrap, wordmark]; doc.body.childNodes = [heroWrap, wordmark];
  heroWrap.parentElement = doc.body; wordmark.parentElement = doc.body;
  doc.createRange = () => ({
    selectNodeContents() {},
    getClientRects: () => [{ x: 64, y: 800, width: 420, height: 112 }],
    getBoundingClientRect: () => ({ x: 64, y: 800, width: 420, height: 112 }),
  });

  const nodes = htmlToNodes(doc);
  const photo = nodes.find(n => n.name === 'hero-photo-slot');
  expect(photo).toMatchObject({ x: 592, y: 186, width: 774, height: 680 });
  const strokeText = nodes.find(n => n.type === 'text' && n.text === 'POP弹');
  expect(strokeText).toMatchObject({ fillOpacity: 0, stroke: '#1a1a2e', strokeOpacity: 1, strokeWidth: 2 });
});

it('keeps in-flow z-index relative children in strict DOM order inside Auto Layout and lets row-nested flex columns hug width', () => {
  const { doc, element } = fixture({
    css: { display: 'flex', flexDirection: 'column', backgroundColor: 'rgb(250, 246, 241)' },
    rect: { x: 0, y: 0, width: 390, height: 844 },
  });

  const statusBar = element('DIV', 'status-bar', {
    display: 'flex', flexDirection: 'row', justifyContent: 'space-between', position: 'relative', zIndex: '10',
  }, []);
  statusBar.getBoundingClientRect = () => ({ x: 0, y: 0, width: 390, height: 40 });

  const row = element('DIV', 'list-item-2', {
    display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '14px',
  }, []);
  row.getBoundingClientRect = () => ({ x: 20, y: 50, width: 350, height: 48 });

  const rightCol = element('DIV', 'item2-right', {
    display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: '0',
  }, [{ nodeType: 3, textContent: '¥128' }]);
  rightCol.getBoundingClientRect = () => ({ x: 336, y: 56, width: 34, height: 32 });
  row.children = [rightCol]; row.childNodes = [rightCol]; rightCol.parentElement = row;

  const bottomNav = element('DIV', 'bottom-nav', {
    display: 'flex', flexDirection: 'row', position: 'sticky',
  }, []);
  bottomNav.getBoundingClientRect = () => ({ x: 0, y: 780, width: 390, height: 64 });

  doc.body.children = [statusBar, row, bottomNav];
  doc.body.childNodes = [statusBar, row, bottomNav];
  statusBar.parentElement = doc.body;
  row.parentElement = doc.body;
  bottomNav.parentElement = doc.body;

  const nodes = htmlToNodes(doc);
  const topLevelOrder = nodes
    .filter(n => ['status-bar', 'list-item-2', 'bottom-nav'].includes(n.name))
    .map(n => n.name);
  expect(topLevelOrder).toEqual(['status-bar', 'list-item-2', 'bottom-nav']);

  const rightNode = nodes.find(n => n.name === 'item2-right');
  expect(rightNode?.autoLayout?.widthMode).toBe('hug');
});

it('keeps multi-column CSS grid containers non-AutoLayout even while streaming the first child and expands dashboard Lucide icons', async () => {
  const { expandLucideIcons } = await import('../../../src/canvas/agent/html_pipeline/lucide.js');
  for (const icon of ['layout-dashboard', 'activity', 'cpu', 'bar-chart-2', 'sliders', 'hard-drive', 'save']) {
    expect(expandLucideIcons(`<i data-lucide="${icon}"></i>`)).toContain('<svg');
  }

  const { doc, element } = fixture({ css: { display: 'block' }, rect: { x: 0, y: 0, width: 1440, height: 1080 } });
  const grid = element('DIV', 'two-col-grid', {
    display: 'grid', gridTemplateColumns: '670px 670px', gap: '60px',
  }, []);
  grid.getBoundingClientRect = () => ({ x: 20, y: 40, width: 1400, height: 900 });
  const onlyFirstChildSoFar = element('DIV', 'left-panel', { display: 'flex', flexDirection: 'column' }, []);
  onlyFirstChildSoFar.getBoundingClientRect = () => ({ x: 20, y: 40, width: 670, height: 900 });
  grid.children = [onlyFirstChildSoFar];
  grid.childNodes = [onlyFirstChildSoFar];
  onlyFirstChildSoFar.parentElement = grid;
  doc.body.children = [grid]; doc.body.childNodes = [grid]; grid.parentElement = doc.body;

  const nodes = htmlToNodes(doc);
  const gridNode = nodes.find(n => n.name === 'two-col-grid');
  expect(gridNode?.type).toBe('frame');
  expect(gridNode?.autoLayout).toBeUndefined();

  // CSP-blocked external <img src="https://..."> automatically rescues into an imagePrompt slot
  const photoCell = element('DIV', 'photo-cell', { display: 'flex', paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px', borderTopWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px', borderLeftWidth: '0px' }, []);
  photoCell.getBoundingClientRect = () => ({ x: 520, y: 80, width: 480, height: 600 });
  const blockedImg = element('IMG', 'basalt-img', { display: 'block', height: '100%' }, []);
  blockedImg.className = 'w-full h-full object-cover';
  blockedImg.getAttribute = (name) => ({ src: 'https://placehold.co/800x1200?text=Basalt+Cliff', alt: 'Icelandic Basalt Cliff Face' }[name] ?? null);
  blockedImg.getBoundingClientRect = () => ({ x: 520, y: 80, width: 480, height: 600 });
  photoCell.children = [blockedImg]; photoCell.childNodes = [blockedImg]; blockedImg.parentElement = photoCell;
  doc.body.children = [grid, photoCell]; doc.body.childNodes = [grid, photoCell]; photoCell.parentElement = doc.body;
  const rescued = htmlToNodes(doc).find(n => n.name === 'basalt-img');
  expect(rescued?.imagePrompt).toContain('Icelandic Basalt Cliff Face');
  expect(rescued?.height).toBe(600);
});

it('preserves CSS transform rotation on vertical Swiss poster text and expands receipt-text Lucide icon', async () => {
  const { expandLucideIcons } = await import('../../../src/canvas/agent/html_pipeline/lucide.js');
  expect(expandLucideIcons('<i data-lucide="receipt-text"></i>')).toContain('<svg');

  const { doc, element } = fixture({ css: { display: 'block' }, rect: { x: 0, y: 0, width: 900, height: 1200 } });
  const rotLabel = element('DIV', 'text-vertical', {
    display: 'block', position: 'absolute', fontSize: '48px', lineHeight: '56px',
    transform: 'matrix(0, 1, -1, 0, 0, 0)', color: 'rgb(26, 26, 26)',
  }, [{ nodeType: 3, textContent: 'VOL.07 — UNDERGROUND' }]);
  rotLabel.offsetWidth = 600;
  rotLabel.offsetHeight = 56;
  rotLabel.getBoundingClientRect = () => ({ x: 750, y: 200, width: 56, height: 600 });
  doc.body.children = [rotLabel]; doc.body.childNodes = [rotLabel]; rotLabel.parentElement = doc.body;
  doc.createRange = () => ({
    selectNodeContents() {},
    getClientRects: () => [{ x: 750, y: 200, width: 56, height: 600 }],
    getBoundingClientRect: () => ({ x: 750, y: 200, width: 56, height: 600 }),
  });

  const textNode = htmlToNodes(doc).find(n => n.type === 'text' && n.text.includes('VOL.07'));
  expect(textNode).toMatchObject({ rotation: 90, boxWidth: 0 });
  expect(textNode.x + textNode.width / 2).toBeCloseTo(778, 0);
  expect(textNode.y + textNode.height / 2).toBeCloseTo(500, 0);
});

it('places SVG path points in document space like ellipses', () => {
  const svg = {
    nodeType: 1, tagName: 'SVG', dataset: { vooId: 'icon' }, parentElement: null,
    css: { opacity: '1', backgroundColor: 'transparent', display: 'inline', visibility: 'visible', fill: 'none', stroke: 'none', strokeWidth: '0', color: 'white', fillOpacity: '1', strokeOpacity: '1' },
    childNodes: [], children: [],
    getAttribute: name => (name === 'viewBox' ? '0 0 10 10' : null),
    getBoundingClientRect: () => ({ x: 100, y: 50, width: 20, height: 20 }),
  };
  const path = {
    nodeType: 1, tagName: 'PATH', dataset: {}, parentElement: svg,
    css: { opacity: '1', display: 'inline', visibility: 'visible', fill: 'rgb(255, 255, 255)', stroke: 'none', strokeWidth: '0', color: 'white', fillOpacity: '1', strokeOpacity: '1' },
    childNodes: [], children: [],
    getAttribute: name => (name === 'd' ? 'M 2 2 L 8 8' : null),
    getBoundingClientRect: () => ({ x: 100, y: 50, width: 20, height: 20 }),
  };
  svg.childNodes = [path]; svg.children = [path];
  const doc = { body: svg, defaultView: { getComputedStyle: el => el.css }, createRange: () => ({ getClientRects: () => [], getBoundingClientRect: () => null }) };
  const node = htmlToNodes(doc).find(n => n.type === 'path');
  expect(node.points.map(p => [p.x, p.y])).toEqual([[104, 54], [116, 66]]);
});
