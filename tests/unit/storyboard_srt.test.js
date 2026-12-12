import { describe, expect, it } from "vitest";
import { buildStoryboardSrt, formatSrtTime } from "../../src/canvas/storyboard/storyboard_srt.js";

const shots = [
  {
    id: "a",
    duration: 0.6,
    videoAsset: { duration: 0.6 },
    captionText: "第一行\n第二行",
  },
  {
    id: "b",
    duration: 0.6,
    videoAsset: { duration: 0.6 },
    transitionIn: "dissolve",
    transitionDuration: 0.2,
    captionText: "Second caption",
  },
];

describe("storyboard SRT", () => {
  it("formats millisecond timestamps", () => {
    expect(formatSrtTime(3661.234)).toBe("01:01:01,234");
    expect(formatSrtTime(0)).toBe("00:00:00,000");
  });

  it("keeps Chinese and multiline text with transition-aware times", () => {
    const srt = buildStoryboardSrt(shots, { fps: 10 });
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:00,600\n第一行\n第二行");
    expect(srt).toContain("2\n00:00:00,400 --> 00:00:01,000\nSecond caption");
  });

  it("recomputes order and times instead of reusing old cues", () => {
    const srt = buildStoryboardSrt([shots[1], shots[0]], { fps: 10 });
    expect(srt.indexOf("Second caption")).toBeLessThan(srt.indexOf("第一行"));
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:00,600\nSecond caption");
    expect(srt).toContain("2\n00:00:00,600 --> 00:00:01,200\n第一行\n第二行");
  });

  it("honours an edited subtitle window and clamps it after a trim", () => {
    const edited = [{ ...shots[0], subtitleIn: 0.1, subtitleOut: 0.5 }];
    expect(buildStoryboardSrt(edited, { fps: 10 })).toContain("00:00:00,100 --> 00:00:00,500");
    const trimmed = [{ ...edited[0], outPoint: 0.3 }];
    expect(buildStoryboardSrt(trimmed, { fps: 10 })).toContain("00:00:00,100 --> 00:00:00,300");
  });

  it("skips shots without a caption", () => {
    expect(buildStoryboardSrt([{ ...shots[0], captionText: "  " }], { fps: 10 })).toBe("");
  });
});
