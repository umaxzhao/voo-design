import { describe, expect, it } from "vitest";
import { checkCn, checkDesignIndexes, checkGetdesign, checkStringers } from "../../scripts/check-design-indexes.mjs";
import { CN_STYLES } from "../../src/canvas/cn_styles_index.js";

describe("design index check", () => {
  it("reports no duplicate or malformed entries", () => {
    const report = checkDesignIndexes();
    expect(report.problems).toEqual([]);
  });

  it("covers every index", () => {
    const stringers = checkStringers();
    const getdesign = checkGetdesign();
    const cn = checkCn();
    expect(stringers.entries).toBeGreaterThan(0);
    expect(stringers.uniqueIds).toBe(stringers.entries);
    expect(getdesign.entries).toBeGreaterThan(0);
    expect(getdesign.uniqueIds).toBe(getdesign.entries);
    expect(cn.entries).toBe(22);
    expect(cn.uniqueIds).toBe(cn.entries);
    expect(cn.uniqueSlugs).toBe(cn.entries);
    expect(cn.problems).toEqual([]);
  });

  it("fails a cn index with a duplicate, a bad palette or an unknown family", () => {
    const base = CN_STYLES[0];
    const report = checkCn([
      { ...base, id: "cn-broken", appTypes: ["not-a-family"], colors: { ...base.colors, brand: "red" } },
      { ...base, id: "cn-broken" },
    ]);
    expect(report.problems).toEqual(expect.arrayContaining([
      "cn-broken: unknown family not-a-family",
      "cn-broken: bad brand",
      "duplicate id cn-broken",
      "duplicate slug " + base.slug,
    ]));
  });

  it("fails a cn entry with broken tokens or a wrong-sized reference", () => {
    const base = CN_STYLES[0];
    const report = checkCn([{
      ...base,
      id: "cn-tokens",
      radius: { card: 18 },
      typeScale: { hero: 10, title: 20, body: 20, caption: 30 },
      cardPreview: base.coverImage,
    }]);
    expect(report.problems).toEqual(expect.arrayContaining([
      "cn-tokens: radius missing chip",
      "cn-tokens: radius missing button",
      "cn-tokens: radius missing panel",
      "cn-tokens: type scale out of order",
      `cn-tokens: ${base.coverImage} is 480x270, expected 640x360`,
    ]));
  });
});
