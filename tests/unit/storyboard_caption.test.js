import { describe, expect, it, vi } from "vitest";
import {
  drawCaption,
  layoutCaption,
  wrapCaptionText,
} from "../../src/canvas/storyboard/storyboard_caption.js";

const measure = (text) => text.length * 10;

describe("storyboard captions", () => {
  it("wraps Chinese per character and keeps explicit line breaks", () => {
    const lines = wrapCaptionText(measure, "品牌叙事短片需要多行中文字幕\nSecond line", 100);
    expect(lines[0].length).toBeLessThanOrEqual(10);
    expect(lines.join(" ")).toContain("Second");
    expect(lines.join("")).not.toContain("\n");
  });

  it.each([[1920, 1080], [1080, 1920], [1080, 1080]])(
    "keeps a long multiline caption inside the %i×%i safe area",
    (width, height) => {
      const ctx = {
        font: "",
        measureText(text) {
          const size = Number(/ ([\d.]+)px/.exec(this.font)?.[1] ?? 10);
          return { width: measure(text) * (size / 10) };
        },
        textAlign: "",
        textBaseline: "",
        fillStyle: "",
      };
      const layout = layoutCaption(
        ctx,
        {
          captionText: "这是一个很长的中文字幕标题，用来验证在竖屏和横屏里都不会被裁掉",
          captionSize: 72,
          captionPosition: "bottom",
        },
        width,
        height,
      );
      expect(layout.lines.length).toBeGreaterThan(1);
      expect(layout.y).toBeGreaterThanOrEqual(0);
      expect(layout.y + layout.blockHeight).toBeLessThanOrEqual(height);
      expect(layout.blockWidth).toBeLessThanOrEqual(width);
    },
  );

  it("paints every line and the background bar", () => {
    const fillText = vi.fn();
    const fill = vi.fn();
    const ctx = {
      measureText: (text) => ({ width: measure(text) }),
      fillText,
      fill,
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      font: "",
      textAlign: "",
      textBaseline: "",
      fillStyle: "",
    };
    const layout = drawCaption(
      ctx,
      { captionText: "第一行\n第二行", captionPosition: "top", captionBackground: true },
      800,
      600,
    );
    expect(layout.lines).toHaveLength(2);
    expect(fillText).toHaveBeenCalledTimes(2);
    expect(fill).toHaveBeenCalledTimes(1);
  });
});
