import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CONTINUITY_LIMITS,
  buildContinuityContext,
  extractContinuityFacts,
  formatContinuityContext,
} from '../../src/canvas/agent/design_system/continuity.js';
import { buildDocumentDesignContext } from '../../src/canvas/editor/design_tokens.js';
import { runAgentTurn } from '../../src/canvas/agent/canvas_agent.js';

afterEach(() => vi.unstubAllGlobals());

function text(id, fontFamily) {
  return { id, kind: 'text', text: '标题', fontFamily };
}

/** Chinese homepage: brand variables, real fonts, a component, icons and photos. */
function chineseHomepage() {
  return {
    width: 1440,
    height: 2400,
    variablesV2: {
      collections: [{
        id: 'c1', name: 'Colors', modes: [{ id: 'm1', name: '浅色' }],
        variables: [{ id: 'var-1', name: '品牌/主色', type: 'color', valuesByMode: { m1: '#A85432' } }],
      }],
      activeModeByCollection: { c1: 'm1' },
    },
    colorVariables: [{ id: 'var-1', name: '品牌/主色', value: '#A85432' }, { id: 'var-2', name: '中性/文字', value: '#171717' }],
    designSystem: { typography: { fontHeadline: '思源黑体', fontBody: 'Noto Sans SC', fontLabel: 'Noto Sans SC' } },
    components: { 'comp-1': { canvasId: 'comp-1', name: '商品卡片', nodes: [] } },
    nodes: [
      text('t1', 'Noto Sans SC, sans-serif'),
      text('t2', 'Noto Sans SC, sans-serif'),
      text('t3', '思源黑体, sans-serif'),
      { id: 'i1', kind: 'path', icon: 'shopping-cart' },
      { id: 'i2', kind: 'path', icon: 'shopping-cart' },
      { id: 'i3', kind: 'path', icon: 'search' },
      { id: 'p1', kind: 'image', name: '商品主图' },
      { id: 'p2', kind: 'image', name: '品牌横幅' },
      { id: 'n1', kind: 'canvasInstance', sourceCanvasId: 'comp-1' },
      { id: 'n2', kind: 'canvasInstance', sourceCanvasId: 'comp-1' },
    ],
  };
}

const chineseHistory = [
  { role: 'user', content: '做一个中文首页' },
  { role: 'assistant', content: '已创建首页' },
  { role: 'user', content: '不要用蓝色，主色改成品牌色' },
  { role: 'user', content: '字体换成思源黑体' },
];

describe('document-grounded continuity', () => {
  it('carries the homepage facts into the product-detail turn', () => {
    const context = buildContinuityContext(chineseHomepage(), {
      userText: '接着做商品详情页',
      history: chineseHistory,
    });
    expect(context).toContain('品牌/主色=#A85432');
    expect(context).toContain('中性/文字=#171717');
    expect(context).toContain('"Noto Sans SC" x2');
    expect(context).toContain('declared (user override) fontHeadline "思源黑体"');
    expect(context).toContain('"商品卡片" id comp-1 x2');
    expect(context).toContain('shopping-cart x2');
    expect(context).toContain('"商品主图"');
    expect(context).toContain('[reject] "不要用蓝色，主色改成品牌色"');
    expect(context).toContain('[correct] "字体换成思源黑体"');
    // Assistant prose is never treated as a user correction.
    expect(context).not.toContain('已创建首页');
    expect(context.length).toBeLessThanOrEqual(CONTINUITY_LIMITS.maxChars);
  });

  it('follows the current revision and never reuses a stale snapshot', () => {
    const homepage = chineseHomepage();
    const first = buildContinuityContext(homepage, { revision: 'rev-1' });
    const edited = {
      ...homepage,
      variablesV2: undefined,
      colorVariables: [{ id: 'var-3', name: '品牌/主色', value: '#0055AA' }],
      nodes: [text('t9', 'Inter, sans-serif')],
    };
    const second = buildContinuityContext(edited, { revision: 'rev-2' });
    const firstAgain = buildContinuityContext(homepage, { revision: 'rev-1' });
    expect(firstAgain).toBe(first);
    expect(second).not.toBe(first);
    expect(second).toContain('#0055AA');
    expect(second).toContain('"Inter" x1');
    expect(second).not.toContain('#A85432');
    expect(second).not.toContain('shopping-cart');
    expect(extractContinuityFacts(homepage, { revision: 'rev-1' }).revision).toBe('rev-1');
    expect(extractContinuityFacts(edited, { revision: 'rev-2' }).revision).toBe('rev-2');
  });

  it('is read-only, so undo restores exactly the previous context', () => {
    const deepFreeze = (value) => {
      if (value && typeof value === 'object') {
        for (const child of Object.values(value)) deepFreeze(child);
        Object.freeze(value);
      }
      return value;
    };
    const snapshot = deepFreeze(chineseHomepage());
    const before = JSON.stringify(snapshot);
    expect(() => buildContinuityContext(snapshot, { history: chineseHistory })).not.toThrow();
    expect(JSON.stringify(snapshot)).toBe(before);
    const edited = { ...chineseHomepage(), colorVariables: [...chineseHomepage().colorVariables, { id: 'v9', name: '临时色', value: '#000000' }] };
    expect(buildContinuityContext(edited)).not.toBe(buildContinuityContext(snapshot));
    expect(buildContinuityContext(snapshot)).toBe(buildContinuityContext(snapshot));
  });

  it('keeps projects isolated from each other', () => {
    const projectA = chineseHomepage();
    const projectB = {
      width: 800,
      height: 600,
      colorVariables: [{ id: 'b1', name: 'B/品牌色', value: '#00AA66' }],
      components: { 'comp-B': { canvasId: 'comp-B', name: 'B 按钮', nodes: [] } },
      nodes: [text('b-t1', 'Georgia, serif'), { id: 'b-n1', kind: 'canvasInstance', sourceCanvasId: 'comp-B' }],
    };
    const a = buildContinuityContext(projectA, { history: [{ role: 'user', content: '不要用红色' }] });
    const b = buildContinuityContext(projectB, { history: [{ role: 'user', content: '改成绿色' }] });
    expect(a).toContain('品牌/主色');
    expect(a).not.toContain('B/品牌色');
    expect(a).not.toContain('comp-B');
    expect(b).toContain('B/品牌色');
    expect(b).not.toContain('品牌/主色');
    expect(b).not.toContain('comp-1');
    expect(a).not.toContain('改成绿色');
    expect(b).not.toContain('不要用红色');
  });

  it('bounds large documents while keeping the highest-priority facts', () => {
    const nodes = [];
    for (let index = 0; index < 500; index += 1) nodes.push(text(`t${index}`, `Font ${index % 200}, sans-serif`));
    for (let index = 0; index < 100; index += 1) nodes.push({ id: `i${index}`, kind: 'path', icon: `icon-${index % 50}` });
    for (let index = 0; index < 50; index += 1) nodes.push({ id: `p${index}`, kind: 'image', name: `photo-${index}` });
    const doc = {
      width: 1440,
      height: 900,
      colorVariables: Array.from({ length: 500 }, (_, index) => ({ id: `v${index}`, name: `变量/${index}`, value: `#0000${String(index % 100).padStart(2, '0')}` })),
      nodes,
    };
    const facts = extractContinuityFacts(doc, { history: Array.from({ length: 50 }, (_, index) => ({ role: 'user', content: `改成颜色 ${index}` })) });
    expect(facts.variables).toHaveLength(CONTINUITY_LIMITS.maxVariables);
    expect(facts.variables[0].name).toBe('变量/0');
    expect(facts.fonts.inUse).toHaveLength(CONTINUITY_LIMITS.maxFonts);
    expect(facts.icons).toHaveLength(CONTINUITY_LIMITS.maxIcons);
    expect(facts.images).toHaveLength(CONTINUITY_LIMITS.maxImages);
    expect(facts.corrections).toHaveLength(CONTINUITY_LIMITS.maxCorrections);
    const context = formatContinuityContext(facts);
    expect(context.length).toBeLessThanOrEqual(CONTINUITY_LIMITS.maxChars);
    // Size versus fidelity: the whole document is far larger, the kept facts remain exact.
    expect(context.length * 5).toBeLessThan(JSON.stringify(doc).length);
    expect(context).toContain('变量/0=');
  });

  it('returns nothing for an empty document and keeps legacy context unchanged', () => {
    expect(buildContinuityContext({ width: 100, height: 100, nodes: [] })).toBe('');
    expect(buildDocumentDesignContext({})).toBe('');
  });

  it('is wired into the existing document-context seam of an agent turn', async () => {
    const doc = chineseHomepage();
    vi.stubGlobal('window', { __vooEditor: { getDocument: () => doc } });
    const streamStep = vi.fn(async () => ({ text: '好的', toolCalls: [] }));
    await runAgentTurn({
      config: {}, history: chineseHistory, userText: '接着做商品详情页',
      tools: [], executeTool: vi.fn(), streamStep,
    });
    const system = streamStep.mock.calls[0][0].messages[0].content;
    expect(system).toContain('Document continuity');
    expect(system).toContain('品牌/主色=#A85432');
    expect(system).toContain('"商品卡片" id comp-1');
    expect(system).toContain('[correct] "字体换成思源黑体"');
  });
});
