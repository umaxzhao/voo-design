import { describe, expect, it } from "vitest";
import { htmlFromTurn } from "../../src/content/html_result.js";

const turnWith = (text) => ({
  querySelectorAll: () => [{ textContent: text }],
});

describe("htmlFromTurn", () => {
  it("returns a complete HTML document", () => {
    const html = "<!doctype html><html><body><main>Hello</main></body></html>";
    expect(htmlFromTurn(turnWith("```html\n" + html + "\n```"))).toBe(html);
  });

  it("wraps a fenced SVG so the HTML importer can build vector layers", () => {
    const result = htmlFromTurn(
      turnWith('```svg\n<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>\n```'),
    );
    expect(result).toContain("<svg viewBox=\"0 0 24 24\">");
    expect(result).toContain("<body>");
  });

  it("wraps a raw SVG block", () => {
    const result = htmlFromTurn(
      turnWith('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'),
    );
    expect(result).toContain("<rect width=\"10\" height=\"10\"/>");
  });

  it("ignores image markdown and prose", () => {
    expect(htmlFromTurn(turnWith("![apple](https://example.com/apple.png)"))).toBe("");
    expect(htmlFromTurn(turnWith("Here is your icon."))).toBe("");
  });
});
