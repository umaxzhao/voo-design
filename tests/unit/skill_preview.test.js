import { describe, expect, it } from "vitest";
import { isSafePreviewUrl, parseSkillPreview } from "../../src/shared/skill_preview.js";

describe("parseSkillPreview", () => {
  it("extracts fenced code blocks with their language", () => {
    const blocks = parseSkillPreview("Intro\n```js\nconst a = 1;\n```\nOutro");
    expect(blocks.filter((b) => b.type === "code")).toHaveLength(1);
    const code = blocks.find((b) => b.type === "code");
    expect(code).toMatchObject({ language: "js", text: "const a = 1;" });
  });

  it("keeps an unterminated fence as a code block", () => {
    const blocks = parseSkillPreview("```\nno end");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "code", text: "no end" });
  });

  it("turns http(s) markdown links into link segments", () => {
    const [block] = parseSkillPreview("See [docs](https://example.com/a) now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "docs", href: "https://example.com/a" },
      { type: "text", text: " now" },
    ]);
  });

  it("never turns javascript: or data: links into link segments", () => {
    const [block] = parseSkillPreview("[bad](javascript:alert(1)) and [data](data:text/html,x)");
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
    expect(block.segments.map((s) => s.text).join("")).toContain("javascript:alert(1)");
  });

  it("normalises CRLF", () => {
    const blocks = parseSkillPreview("a\r\nb");
    expect(blocks[0].text).toBe("a\nb");
  });

  it("isSafePreviewUrl only allows http and https", () => {
    expect(isSafePreviewUrl("https://example.com")).toBe(true);
    expect(isSafePreviewUrl("http://example.com")).toBe(true);
    expect(isSafePreviewUrl("javascript:alert(1)")).toBe(false);
    expect(isSafePreviewUrl("data:text/html,x")).toBe(false);
    expect(isSafePreviewUrl("file:///etc/passwd")).toBe(false);
    expect(isSafePreviewUrl("not a url")).toBe(false);
  });
});
