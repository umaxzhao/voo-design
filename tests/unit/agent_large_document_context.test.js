import { expect, it, vi } from 'vitest';
import { readSelectionContext, promptWithSelection } from '../../src/canvas/components/agent-panel/selection_context.js';

function page(pageId, chinese) {
  const name = chinese ? '商品卡片' : 'Product card';
  const nodes = [
    { id: 'frame', kind: 'group', isFrame: true, width: 1200 },
    { id: 'row', kind: 'group', parentId: 'frame', autoLayout: { direction: 'horizontal', gap: 24, padding: 16, widthMode: 'fixed' } },
    ...Array.from({ length: 8000 }, (_, i) => ({ id: `noise-${i}`, kind: 'text', name: i % 2 ? 'Subtitle' : '副标题', parentId: 'frame' })),
    { id: 'card', kind: 'group', name, parentId: 'row', layoutWidth: 'fill', fill: '#123456', width: 340 },
    ...Array.from({ length: 600 }, (_, i) => ({ id: `decoration-${i}`, kind: 'text', name: 'Label', text: '标签'.repeat(80), parentId: 'card' })),
    { id: 'body', kind: 'group', parentId: 'card', autoLayout: { direction: 'vertical', gap: 8, heightMode: 'hug' } },
    { id: `sub-${pageId}`, kind: 'text', name: chinese ? '副标题' : 'Subtitle', parentId: 'body', fontSize: 14, text: chinese ? '新品上市' : 'New arrivals', constraints: { horizontal: 'stretch', vertical: 'top' } },
    { id: `peer-${pageId}`, kind: 'group', name, parentId: 'row', fill: '#abcdef', width: 340 },
    { id: 'locked', kind: 'group', name, parentId: 'row', locked: true },
  ];
  let ids = ['card'];
  const engine = {
    getDocument: () => ({ nodes }), getSelectedIds: () => ids,
    getNode: id => nodes.find(n => n.id === id),
  };
  const read = () => readSelectionContext(engine, { documentId: 'doc', pageId });
  return { read, engine, select: next => { ids = next; }, nodes };
}

function payload(prompt) {
  return JSON.parse(prompt.split('\n')[1] ?? '{}');
}

it('measures grounded IDs and field coverage on two editor pages with identical card IDs', () => {
  let recalled = 0, fields = 0, wrong = 0, bytes = 0;
  const times = [];
  for (const chinese of [true, false]) {
    const id = chinese ? 'cn' : 'en';
    const { read } = page(id, chinese);
    const requests = chinese
      ? ['仅修改当前卡片的副标题', '同组其他卡片采用选中样式', '按现有布局适配移动宽度']
      : ['Edit only the subtitle', 'Apply this style to the other cards in the group', 'Adapt this layout to mobile width'];
    for (const [index, request] of requests.entries()) {
      let message;
      for (let i = 0; i < 12; i++) {
        const start = performance.now();
        message = promptWithSelection(request, read());
        if (i >= 2) times.push(performance.now() - start);
      }
      bytes += Buffer.byteLength(message);
      const context = payload(message);
      const nodes = [...context.selection, ...(context.related ?? [])];
      const get = key => nodes.find(n => n.nodeId === key);
      recalled += Number(!!get([`sub-${id}`, `peer-${id}`, 'row'][index]));
      fields += [get('card')?.layoutWidth === 'fill', get('card')?.fill === '#123456', get('row')?.autoLayout?.gap === 24,
        get('body')?.autoLayout?.heightMode === 'hug', get(`sub-${id}`)?.parentId === 'body', get(`sub-${id}`)?.fontSize === 14,
        get(`peer-${id}`)?.fill === '#abcdef', get('locked')?.locked === true].filter(Boolean).length;
      wrong += nodes.filter(n => n.nodeId.startsWith('noise-') || n.nodeId.endsWith(chinese ? '-en' : '-cn')).length;
      expect(context.selection.map(n => n.nodeId)).toEqual(['card']);
      expect(Buffer.byteLength(message)).toBeLessThan(13000);
    }
  }
  times.sort((a, b) => a - b);
  console.info({ recalled, fields, wrong, bytes, medianMs: times[30], p95Ms: times[57] });
  expect({ recalled, fields, wrong }).toEqual({ recalled: 6, fields: 48, wrong: 0 });
});

it('does not mix old IDs with a changed selection or a replaced editor', () => {
  const cn = page('cn', true), en = page('en', false);
  vi.stubGlobal('window', { __vooEditor: cn.engine, __vooEditors: { cn: cn.engine, en: en.engine } });
  try {
    const old = cn.read();
    cn.select(['peer-cn']);
    expect(promptWithSelection('edit', old)).not.toContain('"nodeId":"card"');
    const next = cn.read();
    window.__vooEditor = en.engine;
    expect(promptWithSelection('edit', next)).not.toContain('peer-cn');
    expect(promptWithSelection('edit', en.read())).toContain('sub-en');
  } finally { vi.unstubAllGlobals(); }
});

it.each(['副标题', 'Subtitle'])('prioritizes a late %s over layout and text distractors and refreshes inherited state', name => {
  const { nodes, read } = page('cn', true);
  const stale = read();
  for (const layer of nodes) {
    if (layer.name === 'Label') layer.layoutWidth = 'fill';
    if (layer.id === 'body') layer.locked = true;
    if (layer.id === 'sub-cn') layer.name = name;
  }
  const message = promptWithSelection(`Edit ${name}`, stale);
  const { related, truncated } = payload(message);
  expect(truncated).toBe(true);
  expect(related.find(n => n.nodeId === 'sub-cn')).toMatchObject({
    parentId: 'body', name, locked: true, constraints: { horizontal: 'stretch', vertical: 'top' },
  });
  expect(related.findIndex(n => n.nodeId === 'sub-cn')).toBeLessThan(related.findIndex(n => n.nodeId === 'decoration-0'));
  expect(Buffer.byteLength(message)).toBeLessThan(13000);
});

it('resolves component peers despite renamed instances and terminates on malformed parent cycles', () => {
  const { nodes, read } = page('cn', true);
  const get = id => nodes.find(n => n.id === id);
  get('card').sourceCanvasId = 'master';
  get('peer-cn').sourceCanvasId = 'master';
  get('peer-cn').name = 'Renamed';
  get('frame').parentId = 'row';
  const { related } = payload(promptWithSelection('match style', read()));
  expect(related.find(n => n.nodeId === 'peer-cn')).toMatchObject({ sourceCanvasId: 'master' });
  expect(new Set(related.map(n => n.nodeId)).size).toBe(related.length);
});

it('bounds escaped multibyte selections and flags omitted targets without cutting IDs', () => {
  const { read, nodes, select } = page('cn', true);
  const selected = nodes.slice(2, 102);
  for (const node of selected) node.text = '🧩\n中'.repeat(400);
  select(selected.map(n => n.id));
  const message = promptWithSelection('edit', read());
  const data = payload(message);
  console.info({ multiBytes: Buffer.byteLength(message) });
  expect(Buffer.byteLength(message)).toBeLessThan(13000);
  expect(data.selection.map(n => n.nodeId)).toEqual(selected.map(n => n.id).slice(0, data.selection.length));
  expect(data.selection.length + (data.omittedSelection ?? 0)).toBe(100);
  expect(data.selection.length).toBeGreaterThan(1);
});
