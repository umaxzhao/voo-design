import { describe, expect, it } from "vitest";
import { htmlLang } from "../../src/shared/i18n.js";

describe("html lang", () => {
  it("uses a specific Chinese tag and plain English", () => {
    expect(htmlLang("zh")).toBe("zh-CN");
    expect(htmlLang("en")).toBe("en");
    expect(htmlLang(undefined)).toBe("en");
  });
});
