import { describe, expect, it } from "vitest";
import {
  DESIGN_ARCHETYPE,
  formatDesignPrejudgmentPrompt,
  prejudgeDesignBrief,
} from "../../src/canvas/agent/design_prejudgment.js";
import { shouldUseHtmlPipeline } from "../../src/canvas/agent/html_pipeline/pipeline.js";

describe("design_prejudgment (Juice-style one-shot pre-judgment)", () => {
  it("pre-judges compact centered card geometry for card/component prompts", () => {
    const result = prejudgeDesignBrief(
      "在画布中央画一个简洁的深色音乐播放器卡片，包含封面、歌名和播放按钮",
      { width: 1200, height: 800, nodes: [] },
    );
    expect(result.archetype).toBe(DESIGN_ARCHETYPE.CARD);
    expect(result.width).toBe(360);
    expect(result.height).toBe(460);
    expect(result.x).toBe(420);
    expect(result.y).toBe(170);
    expect(result.polarity).toBe("dark");
    expect(result.canvasEmpty).toBe(true);
  });

  it("pre-judges mobile, poster, slide, page, and explicit WxH overrides", () => {
    expect(prejudgeDesignBrief("设计一个 iOS 手机端设置页面").archetype).toBe(
      DESIGN_ARCHETYPE.MOBILE,
    );
    expect(prejudgeDesignBrief("做一张音乐节海报").archetype).toBe(
      DESIGN_ARCHETYPE.POSTER,
    );
    expect(prejudgeDesignBrief("Create a 800x600 pricing card")).toMatchObject({
      archetype: DESIGN_ARCHETYPE.CARD,
      width: 800,
      height: 600,
    });
  });

  it("includes zero-waste and non-vision guardrails in formatted prompt", () => {
    const prejudgment = prejudgeDesignBrief("画一个深色音乐播放器卡片", {
      width: 1200,
      height: 800,
      nodes: [],
    });
    const textOnlyPrompt = formatDesignPrejudgmentPrompt(prejudgment, {
      supportsVision: false,
    });
    expect(textOnlyPrompt).toContain("empty 1200x800 canvas");
    expect(textOnlyPrompt).toContain("360x460");
    expect(textOnlyPrompt).toContain("clipsContent: true");
    expect(textOnlyPrompt).toContain("Probe");
    expect(textOnlyPrompt).toContain("do NOT loop on capture_canvas");
  });

  it("routes Chinese 画 + card creation prompts on empty canvas to html pipeline", () => {
    const prevDoc = globalThis.document;
    globalThis.document = { createElement: () => ({}) };
    try {
      const editor = { getDocument: () => ({ nodes: [] }) };
      expect(
        shouldUseHtmlPipeline({
          editor,
          userText: "在画布中央画一个简洁的深色音乐播放器卡片",
        }),
      ).toBe(true);
      expect(
        shouldUseHtmlPipeline({
          editor,
          userText: "修改一下现有卡片的颜色",
        }),
      ).toBe(false);
    } finally {
      globalThis.document = prevDoc;
    }
  });
});
