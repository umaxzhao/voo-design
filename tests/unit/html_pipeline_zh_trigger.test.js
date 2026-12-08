import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { shouldUseHtmlPipeline, stripInjectedSelectionContext } from "../../src/canvas/agent/html_pipeline/pipeline.js";
import { promptWithSelection } from "../../src/canvas/components/agent-panel/selection_context.js";

const emptyEditor = { getDocument: () => ({ nodes: [] }) };
const filledEditor = { getDocument: () => ({ nodes: [{ id: "n1" }] }) };

describe("HTML pipeline trigger", () => {
  beforeEach(() => {
    globalThis.document = { createElement: () => ({}) };
  });
  afterEach(() => {
    delete globalThis.document;
  });

  it("keeps the English creation briefs working", () => {
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "Create a landing page for a coffee brand" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "build a dashboard" })).toBe(true);
  });

  it("now recognises Chinese generation briefs", () => {
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "帮我做一个精品咖啡品牌的落地页" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "生成一个数据看板，包含 KPI 和趋势图" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "设计一个移动端应用界面" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "制作一套演示文稿" })).toBe(true);
  });

  it("does not hijack edit requests", () => {
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "修改这个页面的标题" })).toBe(false);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "调整现有看板的颜色" })).toBe(false);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "编辑这个页面的文案" })).toBe(false);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "refine the existing landing page" })).toBe(false);
  });

  it("does not mistake Chinese editorial or editable phrasing for edit intent", () => {
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "设计一个杂志编辑风品牌官网首页，采用非对称编辑排版和编辑专栏" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "生成一个可编辑的活动海报页面" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "设计一个极简代码编辑器界面" })).toBe(true);
  });

  it("allows creating a new side-by-side artboard on a populated canvas for standalone creation briefs", () => {
    expect(shouldUseHtmlPipeline({ editor: filledEditor, userText: "做一个落地页" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: { ...filledEditor, getSelected: () => ({ id: "n1" }) }, userText: "做一个落地页" })).toBe(true);
    expect(shouldUseHtmlPipeline({ editor: filledEditor, userText: "修改这个落地页" })).toBe(false);
    expect(shouldUseHtmlPipeline({ editor: filledEditor, userText: "根据这个设计做一个落地页" })).toBe(false);
  });

  it("ignores promptWithSelection auto-injected target snapshot for standalone new-page briefs", () => {
    const rawBrief = "设计一个欧洲奢华电动超跑品牌官网落地页（VALKYRIE GT），多区块完整长页面";
    const wrapped = promptWithSelection(rawBrief, {
      documentId: "doc-1",
      pageId: "page-1",
      selection: [{ nodeId: "vec-1", name: "Vectorized image", kind: "frame", width: 512, height: 512 }],
    });
    expect(stripInjectedSelectionContext(wrapped)).toBe(rawBrief);
    expect(shouldUseHtmlPipeline({ editor: filledEditor, userText: wrapped })).toBe(true);
  });

  it("honours the explicit disable flag", () => {
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText: "做一个落地页", enabled: false })).toBe(false);
  });
});
