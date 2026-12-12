import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shouldUseHtmlPipeline } from "../../src/canvas/agent/html_pipeline/pipeline.js";

const emptyEditor = { getDocument: () => ({ nodes: [] }) };

beforeAll(() => {
  globalThis.document = { createElement: () => ({}) };
});
afterAll(() => {
  delete globalThis.document;
});

describe("HTML pipeline routing", () => {
  it("keeps a primitive shape brief in the canvas tool loop", () => {
    expect(
      shouldUseHtmlPipeline({
        editor: emptyEditor,
        userText: "draw a red rounded rectangle in the canvas",
      }),
    ).toBe(false);
  });

  it("does not let the appended Creation guide decide the transport", () => {
    const userText =
      "画一个 200×120 的红色圆角矩形，圆角 16px，放在画布左上角 x=40、y=60。然后把它的填充色改成蓝色 #2F6FED，并向右移动 100px（最终 x=140）。\n\n" +
      "Creation guide — Something else...:\nFree-form layout (poster/social/one-pager): settle safe margins, hierarchy and the key visual first, then details.";
    expect(shouldUseHtmlPipeline({ editor: emptyEditor, userText })).toBe(false);
  });

  it("still sends a genuine page brief to the HTML pipeline", () => {
    expect(
      shouldUseHtmlPipeline({
        editor: emptyEditor,
        userText: "设计一个咖啡品牌的落地页，包含首屏、产品区块和页脚",
      }),
    ).toBe(true);
  });
});
