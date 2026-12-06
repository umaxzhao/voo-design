import { afterEach, describe, expect, it } from "vitest";
import { loadLocale, normalizeZhSpacing, t } from "../../src/shared/i18n.js";

describe("zh CJK/ASCII spacing normalization", () => {
  afterEach(async () => {
    await loadLocale("en");
  });

  it("strips spaces between Chinese characters and ASCII letters, digits, or extensions", () => {
    expect(normalizeZhSpacing("编辑于 30 分钟前")).toBe("编辑于30分钟前");
    expect(normalizeZhSpacing("图片转 3D")).toBe("图片转3D");
    expect(normalizeZhSpacing("导入 Figma 文件")).toBe("导入Figma文件");
    expect(normalizeZhSpacing("关于 .voo 工程文件格式")).toBe("关于.voo工程文件格式");
    expect(normalizeZhSpacing("已完成 100% 导出")).toBe("已完成100%导出");
    expect(normalizeZhSpacing("iPhone 16 Pro 原型")).toBe("iPhone 16 Pro原型");
  });

  it("renders edited relative time without spaces in zh locale", async () => {
    await loadLocale("zh");
    const edited = `${t("welcome.edited")}${t("welcome.time.minutesAgo", { n: 30 })}`;
    expect(edited).toBe("编辑于30分钟前");
    expect(t("welcome.pills.web")).toBe("Web应用");
    expect(t("welcome.templates.iphonePrototype")).toBe("iPhone 16 Pro原型");
  });

  it("keeps English spacing intact in en locale", async () => {
    await loadLocale("en");
    const edited = `${t("welcome.edited")}${t("welcome.time.minutesAgo", { n: 30 })}`;
    expect(edited).toBe("Edited 30 min ago");
  });
});
