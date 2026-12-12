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

  it("keeps a balanced parenthesis pair in a link destination", () => {
    const [block] = parseSkillPreview("See [Foo](https://example.com/Foo_(bar)) now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "Foo", href: "https://example.com/Foo_(bar)" },
      { type: "text", text: " now" },
    ]);
  });

  it("keeps nested balanced parentheses in a link destination", () => {
    const [block] = parseSkillPreview("[Foo](https://example.com/Foo_(bar_(baz)))");
    expect(block.segments).toEqual([
      { type: "link", label: "Foo", href: "https://example.com/Foo_(bar_(baz))" },
    ]);
  });

  it("ignores spaces around a link destination", () => {
    const [block] = parseSkillPreview("See [docs]( https://example.com/a ) now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "docs", href: "https://example.com/a" },
      { type: "text", text: " now" },
    ]);
  });

  it("links a destination that carries a title", () => {
    const [block] = parseSkillPreview('See [docs](https://example.com/a "Docs") now');
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "docs", href: "https://example.com/a" },
      { type: "text", text: " now" },
    ]);
  });

  it("keeps a balanced parenthesis pair when a title follows it", () => {
    const [block] = parseSkillPreview("[Foo](https://example.com/Foo_(bar) 'Foo')");
    expect(block.segments).toEqual([
      { type: "link", label: "Foo", href: "https://example.com/Foo_(bar)" },
    ]);
  });

  it("links a destination whose quoted title contains an escaped quote", () => {
    const [block] = parseSkillPreview('See [docs](https://example.com/a "the \\"design\\" guide") now');
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "docs", href: "https://example.com/a" },
      { type: "text", text: " now" },
    ]);
  });

  it("links a destination whose single-quoted title contains an escaped quote", () => {
    const [block] = parseSkillPreview("[docs](https://example.com/a 'it\\'s')");
    expect(block.segments).toEqual([
      { type: "link", label: "docs", href: "https://example.com/a" },
    ]);
  });

  it("does not join a link across two lines", () => {
    const [block] = parseSkillPreview('[a](https://example.com\n"title") next');
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
  });

  it("does not turn an escaped bracket into a link", () => {
    const [block] = parseSkillPreview("Literal \\[not a link\\](https://example.com) here");
    expect(block.segments).toEqual([
      { type: "text", text: "Literal \\[not a link\\](https://example.com) here" },
    ]);
  });

  it("still links after an escaped bracket", () => {
    const [block] = parseSkillPreview("\\[x\\] then [y](https://example.com/y)");
    expect(block.segments).toEqual([
      { type: "text", text: "\\[x\\] then " },
      { type: "link", label: "y", href: "https://example.com/y" },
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

  it("drops empty and whitespace-only text blocks", () => {
    expect(parseSkillPreview("")).toEqual([]);
    expect(parseSkillPreview("   \n\n")).toEqual([]);
    const blocks = parseSkillPreview("\n\n```js\nx\n```\n\n");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "code", language: "js", text: "x" });
  });

  it("accepts an info string with more than one word", () => {
    const blocks = parseSkillPreview("Run this:\n```bash copy\nnpm ci\n```");
    expect(blocks.map((b) => b.type)).toEqual(["text", "code"]);
    expect(blocks[1]).toMatchObject({ type: "code", language: "bash", text: "npm ci" });
  });

  it("accepts a tilde fence", () => {
    const blocks = parseSkillPreview("~~~js\nconst a = 1;\n~~~");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "code", language: "js", text: "const a = 1;" });
  });

  it("accepts a backtick in a tilde fence's info string", () => {
    const blocks = parseSkillPreview("~~~js `inline`\nconst a = 1;\n~~~");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "code", language: "js", text: "const a = 1;" });
  });

  it("does not open a backtick fence whose info string has a backtick", () => {
    const blocks = parseSkillPreview("```js `inline`\nx\n```");
    expect(blocks[0]).toMatchObject({ type: "text", text: "```js `inline`\nx" });
    expect(blocks.some((block) => block.language === "js")).toBe(false);
  });

  it("closes only on a fence at least as long as the opener", () => {
    const blocks = parseSkillPreview("```js\nx\n````");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "code", text: "x" });
  });

  it("keeps a shorter fence inside a longer one", () => {
    const blocks = parseSkillPreview("````md\n```js\nx\n```\n````");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "code", language: "md", text: "```js\nx\n```" });
  });

  it("reads a fence indented under a list item", () => {
    const blocks = parseSkillPreview("1. Install:\n   ```bash\n   npm ci\n   ```\n2. Done");
    expect(blocks.map((b) => b.type)).toEqual(["text", "code", "text"]);
    expect(blocks[1]).toMatchObject({ type: "code", language: "bash", text: "npm ci" });
    expect(blocks[0].text).toBe("1. Install:");
    expect(blocks[2].text).toBe("2. Done");
  });

  it("keeps the content of an indented fence past its indentation", () => {
    const blocks = parseSkillPreview("  ```js\n  if (a) {\n    b();\n  }\n  ```");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "code", text: "if (a) {\n  b();\n}" });
  });

  it("does not open a fence indented like a markdown code block", () => {
    const blocks = parseSkillPreview("    ```js\n    x\n    ```");
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("text");
  });

  it("keeps long content whole instead of truncating it", () => {
    const paragraph = `${"长内容段落 ".repeat(120)}\n`;
    const raw = paragraph.repeat(20) + "```md\n" + "code line\n".repeat(200) + "```";
    const blocks = parseSkillPreview(raw);
    const text = blocks.filter((b) => b.type === "text").reduce((sum, b) => sum + b.text.length, 0);
    const code = blocks.find((b) => b.type === "code");
    expect(text).toBe(paragraph.length * 20 - 1);
    expect(code.text.split("\n")).toHaveLength(200);
    expect(blocks.every((b) => b.type !== "text" || b.text.trim())).toBe(true);
  });
});

describe("parseSkillPreview escaped link destinations", () => {
  it("keeps a backslash-escaped parenthesis in a link destination", () => {
    const [block] = parseSkillPreview("[a](https://example.com/a\\)b) tail");
    expect(block.segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/a)b" },
      { type: "text", text: " tail" },
    ]);
  });

  it("keeps a backslash-escaped opening parenthesis in a link destination", () => {
    const [block] = parseSkillPreview("[a](https://example.com/a\\(b)");
    expect(block.segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/a(b" },
    ]);
  });

  it("unescapes any backslash-escaped punctuation in a link destination", () => {
    const [block] = parseSkillPreview("[a](https://example.com/\\*\\_b)");
    expect(block.segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/*_b" },
    ]);
  });

  it("unescapes a doubled backslash in a link destination", () => {
    const [block] = parseSkillPreview("[a](https://example.com/a\\\\b)");
    expect(block.segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/a\\b" },
    ]);
  });

  it("keeps a backslash before a non-punctuation character in a destination", () => {
    const [block] = parseSkillPreview("[a](https://example.com/a\\qb)");
    expect(block.segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/a\\qb" },
    ]);
  });
});

describe("parseSkillPreview angle-bracket link destinations", () => {
  it("links a destination wrapped in angle brackets", () => {
    const [block] = parseSkillPreview("See [docs](<https://example.com/a>) now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "docs", href: "https://example.com/a" },
      { type: "text", text: " now" },
    ]);
  });

  it("keeps a space inside an angle-bracket destination", () => {
    const [block] = parseSkillPreview("[docs](<https://example.com/a b>)");
    expect(block.segments).toEqual([
      { type: "link", label: "docs", href: "https://example.com/a b" },
    ]);
  });

  it("links an angle-bracket destination that carries a title", () => {
    const [block] = parseSkillPreview('[docs](<https://example.com/a> "Docs")');
    expect(block.segments).toEqual([
      { type: "link", label: "docs", href: "https://example.com/a" },
    ]);
  });

  it("never turns an unsafe angle-bracket destination into a link", () => {
    const [block] = parseSkillPreview("[bad](<javascript:alert(1)>)");
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
  });
});

describe("parseSkillPreview escaped link labels", () => {
  it("links a label with a backslash-escaped closing bracket", () => {
    const [block] = parseSkillPreview("See [a \\] b](https://example.com/x) now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "a ] b", href: "https://example.com/x" },
      { type: "text", text: " now" },
    ]);
  });

  it("unescapes a backslash-escaped opening bracket in a label", () => {
    const [block] = parseSkillPreview("[a \\[b](https://example.com/x)");
    expect(block.segments).toEqual([
      { type: "link", label: "a [b", href: "https://example.com/x" },
    ]);
  });

  it("unescapes a backslash-escaped backslash in a label", () => {
    const [block] = parseSkillPreview("[a \\\\ b](https://example.com/x)");
    expect(block.segments).toEqual([
      { type: "link", label: "a \\ b", href: "https://example.com/x" },
    ]);
  });

  it("unescapes an escaped backslash before the closing label bracket", () => {
    const [block] = parseSkillPreview("[a \\\\](https://example.com/x)");
    expect(block.segments).toEqual([
      { type: "link", label: "a \\", href: "https://example.com/x" },
    ]);
  });

  it("unescapes any backslash-escaped punctuation in a label", () => {
    const [block] = parseSkillPreview("[a \\* b](https://example.com/x)");
    expect(block.segments).toEqual([
      { type: "link", label: "a * b", href: "https://example.com/x" },
    ]);
  });

  it("keeps a backslash before a non-punctuation character in a label", () => {
    const [block] = parseSkillPreview("[a \\q b](https://example.com/x)");
    expect(block.segments).toEqual([
      { type: "link", label: "a \\q b", href: "https://example.com/x" },
    ]);
  });

  it("still links a later link after an escaped opening bracket", () => {
    const [block] = parseSkillPreview("\\[x\\] then [y](https://example.com/y)");
    expect(block.segments).toEqual([
      { type: "text", text: "\\[x\\] then " },
      { type: "link", label: "y", href: "https://example.com/y" },
    ]);
  });
});

describe("parseSkillPreview inline code spans", () => {
  it("keeps a link inside an inline code span literal", () => {
    const [block] = parseSkillPreview("Use `[docs](https://example.com)` literally");
    expect(block.segments).toEqual([
      { type: "text", text: "Use `[docs](https://example.com)` literally" },
    ]);
  });

  it("keeps a link inside a multi-backtick code span literal", () => {
    const [block] = parseSkillPreview("Write ``[a](https://example.com)`` to link");
    expect(block.segments).toEqual([
      { type: "text", text: "Write ``[a](https://example.com)`` to link" },
    ]);
  });

  it("still links after a closed code span", () => {
    const [block] = parseSkillPreview("`x` then [y](https://example.com/y)");
    expect(block.segments).toEqual([
      { type: "text", text: "`x` then " },
      { type: "link", label: "y", href: "https://example.com/y" },
    ]);
  });

  it("does not let a backslash-escaped backtick open a code span", () => {
    const [block] = parseSkillPreview("\\`[a](https://example.com)\\` tail");
    expect(block.segments).toEqual([
      { type: "text", text: "\\`" },
      { type: "link", label: "a", href: "https://example.com" },
      { type: "text", text: "\\` tail" },
    ]);
  });

  it("does not let a code span cross a blank line", () => {
    const [block] = parseSkillPreview(
      "Use `x here.\n\nThen see [docs](https://example.com) and close `y`.",
    );
    expect(block.segments).toEqual([
      { type: "text", text: "Use `x here.\n\nThen see " },
      { type: "link", label: "docs", href: "https://example.com" },
      { type: "text", text: " and close `y`." },
    ]);
  });

  it("still matches a code span across a single line break", () => {
    const [block] = parseSkillPreview("Use `a\nb` and [y](https://example.com/y)");
    expect(block.segments).toEqual([
      { type: "text", text: "Use `a\nb` and " },
      { type: "link", label: "y", href: "https://example.com/y" },
    ]);
  });

  it("links after an unmatched backtick, which is literal text", () => {
    const [block] = parseSkillPreview("`x then [y](https://example.com/y)");
    expect(block.segments).toEqual([
      { type: "text", text: "`x then " },
      { type: "link", label: "y", href: "https://example.com/y" },
    ]);
  });
});

describe("parseSkillPreview angle-bracket autolinks", () => {
  it("turns an http(s) autolink into a link segment", () => {
    const [block] = parseSkillPreview("See <https://example.com/a> now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "https://example.com/a", href: "https://example.com/a" },
      { type: "text", text: " now" },
    ]);
  });

  it("turns an autolink with an uppercase scheme into a link segment", () => {
    const [block] = parseSkillPreview("See <HTTPS://example.com/a> now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "HTTPS://example.com/a", href: "HTTPS://example.com/a" },
      { type: "text", text: " now" },
    ]);
  });

  it("keeps an autolink inside an inline code span literal", () => {
    const [block] = parseSkillPreview("Use `<https://example.com>` literally");
    expect(block.segments).toEqual([
      { type: "text", text: "Use `<https://example.com>` literally" },
    ]);
  });

  it("does not turn a backslash-escaped autolink into a link", () => {
    const [block] = parseSkillPreview("\\<https://example.com>");
    expect(block.segments).toEqual([
      { type: "text", text: "\\<https://example.com>" },
    ]);
  });

  it("never turns a non-http autolink into a link", () => {
    const [block] = parseSkillPreview("<javascript:alert(1)>");
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
  });

  it("does not read an autolink inside an angle-bracket destination twice", () => {
    const [block] = parseSkillPreview("[a](<https://example.com/x>) and <https://example.com/y>");
    expect(block.segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/x" },
      { type: "text", text: " and " },
      { type: "link", label: "https://example.com/y", href: "https://example.com/y" },
    ]);
  });
});

describe("parseSkillPreview nested link labels", () => {
  it("links a label that holds a nested bracket pair", () => {
    const [block] = parseSkillPreview("See [a [b] c](https://example.com/x) now");
    expect(block.segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "a [b] c", href: "https://example.com/x" },
      { type: "text", text: " now" },
    ]);
  });

  it("links an outer label closed by a balanced inner pair", () => {
    const [block] = parseSkillPreview("[[a]](https://example.com/x)");
    expect(block.segments).toEqual([
      { type: "link", label: "[a]", href: "https://example.com/x" },
    ]);
  });

  it("does not wrap a finished link in an outer label", () => {
    const [block] = parseSkillPreview("[a [b](https://example.com/b) c](https://example.com/a)");
    expect(block.segments).toEqual([
      { type: "text", text: "[a " },
      { type: "link", label: "b", href: "https://example.com/b" },
      { type: "text", text: " c](https://example.com/a)" },
    ]);
  });
});

describe("parseSkillPreview images", () => {
  it("keeps an image literal instead of a stray bang plus a link", () => {
    const raw = "![diagram](https://example.com/x.png)";
    const [block] = parseSkillPreview(raw);
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
    expect(block.segments.map((segment) => segment.text).join("")).toBe(raw);
  });

  it("keeps an image with an angle-bracket source literal", () => {
    const raw = "![diagram](<https://example.com/x.png>)";
    const [block] = parseSkillPreview(raw);
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
    expect(block.segments.map((segment) => segment.text).join("")).toBe(raw);
  });

  it("keeps an image literal when its alt text holds a link", () => {
    const raw = "![a [b](https://example.com/b.png)](https://example.com/a.png)";
    const [block] = parseSkillPreview(raw);
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
    expect(block.segments.map((segment) => segment.text).join("")).toBe(raw);
  });

  it("keeps a full reference image literal when its alt text holds a link", () => {
    const raw = "![a [b](https://example.com/b.png)][ref]";
    const [block] = parseSkillPreview(`${raw}\n\n[ref]: https://example.com/a.png`);
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
    expect(block.segments.map((segment) => segment.text).join("")).toBe(`${raw}\n`);
  });

  it("keeps a reference image literal when the definition has an angle destination and title", () => {
    const raw = "![a [b](https://example.com/b.png)][ref] tail";
    const [block] = parseSkillPreview(`${raw}\n\n[ref]: <https://example.com/a.png> "Title"`);
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
    expect(block.segments.map((segment) => segment.text).join("")).toBe(`${raw}\n`);
  });

  it("still links after an escaped bang", () => {
    const [block] = parseSkillPreview("\\![x](https://example.com/x)");
    expect(block.segments).toEqual([
      { type: "text", text: "\\!" },
      { type: "link", label: "x", href: "https://example.com/x" },
    ]);
  });
});

describe("parseSkillPreview reference links", () => {
  it("links a full reference and hides its definition", () => {
    const blocks = parseSkillPreview("See [docs][ref] now\n\n[ref]: https://example.com/a");
    expect(blocks).toHaveLength(1);
    expect(blocks[0].segments).toEqual([
      { type: "text", text: "See " },
      { type: "link", label: "docs", href: "https://example.com/a" },
      { type: "text", text: " now\n" },
    ]);
  });

  it("links a collapsed reference", () => {
    const blocks = parseSkillPreview("[docs][] tail\n\n[docs]: https://example.com/b");
    expect(blocks[0].segments).toEqual([
      { type: "link", label: "docs", href: "https://example.com/b" },
      { type: "text", text: " tail\n" },
    ]);
  });

  it("links a shortcut reference", () => {
    const blocks = parseSkillPreview("Read [docs] first\n\n[docs]: https://example.com/c");
    expect(blocks[0].segments).toEqual([
      { type: "text", text: "Read " },
      { type: "link", label: "docs", href: "https://example.com/c" },
      { type: "text", text: " first\n" },
    ]);
  });

  it("matches a label case-insensitively and ignores extra whitespace", () => {
    const blocks = parseSkillPreview("[Docs][My  REF]\n\n[my ref]: https://example.com/d");
    expect(blocks[0].segments).toEqual([
      { type: "link", label: "Docs", href: "https://example.com/d" },
      { type: "text", text: "\n" },
    ]);
  });

  it("reads an angle-bracket definition destination with a title", () => {
    const blocks = parseSkillPreview("[a][x]\n\n[x]: <https://example.com/e f> \"Title\"");
    expect(blocks[0].segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/e f" },
      { type: "text", text: "\n" },
    ]);
  });

  it("keeps an undefined reference literal", () => {
    const [block] = parseSkillPreview("See [docs][missing] now");
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
  });

  it("does not read a definition inside a code fence", () => {
    const blocks = parseSkillPreview("```md\n[x]: https://example.com/f\n```\n\n[x]");
    expect(blocks[0]).toMatchObject({ type: "code", text: "[x]: https://example.com/f" });
    expect(blocks[1].segments.every((segment) => segment.type === "text")).toBe(true);
  });

  it("reads a definition whose title contains an escaped quote", () => {
    const blocks = parseSkillPreview('[a][x]\n\n[x]: https://example.com/g "the \\"design\\" guide"');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/g" },
      { type: "text", text: "\n" },
    ]);
  });

  it("unescapes a backslash-escaped punctuation in a definition destination", () => {
    const blocks = parseSkillPreview("[a][x]\n\n[x]: https://example.com/\\*");
    expect(blocks[0].segments).toEqual([
      { type: "link", label: "a", href: "https://example.com/*" },
      { type: "text", text: "\n" },
    ]);
  });

  it("keeps an unsafe reference destination literal", () => {
    const [block] = parseSkillPreview("[bad][x]\n\n[x]: javascript:alert(1)");
    expect(block.segments.every((segment) => segment.type === "text")).toBe(true);
  });
});
