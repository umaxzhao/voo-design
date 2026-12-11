import { afterEach, describe, expect, it } from "vitest";
import { selectTextContent } from "../../src/canvas/components/select_text_content.js";

function installSelectionMock() {
  const selection = {
    ranges: [],
    removeAllRanges() {
      this.ranges = [];
    },
    addRange(range) {
      this.ranges.push(range);
    },
    toString() {
      return this.ranges.length ? this.ranges[0].text : "";
    },
  };
  const range = {
    text: "",
    selectNodeContents(element) {
      this.text = element.textContent;
    },
  };
  globalThis.window = { getSelection: () => selection };
  globalThis.document = { createRange: () => range };
  return { selection };
}

afterEach(() => {
  delete globalThis.window;
  delete globalThis.document;
});

describe("selectTextContent", () => {
  it("selects the element's text content", () => {
    const { selection } = installSelectionMock();
    const command = { textContent: "npx skills add appllama/appllama-skills" };
    expect(selectTextContent(command)).toBe(true);
    expect(selection.toString()).toBe("npx skills add appllama/appllama-skills");
  });

  it("returns false for a missing element", () => {
    expect(selectTextContent(null)).toBe(false);
  });

  it("returns false when the selection API throws", () => {
    globalThis.window = {
      getSelection: () => ({
        removeAllRanges() {
          throw new Error("selection unavailable");
        },
        addRange() {},
      }),
    };
    globalThis.document = { createRange: () => ({ selectNodeContents() {} }) };
    expect(selectTextContent({ textContent: "x" })).toBe(false);
  });
});
