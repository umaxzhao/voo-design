import { beforeAll, describe, expect, it } from "vitest";
import { setLocale, t } from "../../src/shared/i18n.js";

beforeAll(async () => {
  await setLocale("zh");
});

describe("Chinese mobile guidance wording", () => {
  it("calls mobile screens screens (屏幕), not pages (页面)", () => {
    const guide = t("welcome.guide.mobile");
    expect(guide).toContain("主要屏幕");
    expect(guide).not.toContain("主要页面");
  });
});
