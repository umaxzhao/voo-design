import { describe, expect, it } from "vitest";
import { checkCatalog, checkCn, checkCnIndexSync, checkDesignIndexes, checkGetdesign, checkGetdesignIndexSync, checkScreenbench, checkStringers, checkStringersBrands, isMainModule } from "../../scripts/check-design-indexes.mjs";
import { buildGetdesignSystems } from "../../scripts/build-getdesign-index.mjs";
import { CN_STYLES } from "../../src/canvas/cn_styles_index.js";
import { STRINGERS_STYLES } from "../../src/canvas/stringers_styles_index.js";
import { STRINGERS_BRANDS } from "../../src/canvas/stringers_brands_index.js";
import { SCREENBENCH_STYLES } from "../../src/canvas/screenbench_styles_index.js";
import { GETDESIGN_MD_SYSTEMS } from "../../src/canvas/getdesign_md_index.js";

describe("design index CLI entry", () => {
  it("recognises the executed file on every platform", () => {
    // `npm run check:indexes` is the gate; if this returns false the CLI does
    // nothing and exits 0, so every index problem is silently hidden.
    expect(isMainModule("/repo/scripts/check-design-indexes.mjs", "file:///repo/scripts/check-design-indexes.mjs")).toBe(true);
    expect(isMainModule("C:\\repo\\scripts\\check-design-indexes.mjs", "file:///C:/repo/scripts/check-design-indexes.mjs")).toBe(true);
  });

  it("decodes a percent-encoded file URL on every platform", () => {
    expect(isMainModule("/repo/scripts/check design.mjs", "file:///repo/scripts/check%20design.mjs")).toBe(true);
  });

  it("does not mistake another file with the same name for the entry", () => {
    expect(isMainModule("/tmp/check-design-indexes.mjs", "file:///repo/scripts/check-design-indexes.mjs")).toBe(false);
    expect(isMainModule(undefined, "file:///repo/scripts/check-design-indexes.mjs")).toBe(false);
  });
});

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

  it("gates the ScreenBench and Stringers brand indexes too", () => {
    // CATALOG_DESIGN_SYSTEMS ships all five catalog sources, but only
    // Stringers, getdesign and cn had a check. A duplicate id or an
    // unregistered hue in the 300-brand or 28-style index passed the gate
    // unnoticed because nothing ever read those two files.
    const screenbench = checkScreenbench();
    expect(screenbench.entries).toBe(SCREENBENCH_STYLES.length);
    expect(screenbench.uniqueIds).toBe(screenbench.entries);
    expect(screenbench.problems).toEqual([]);
    const brands = checkStringersBrands();
    expect(brands.entries).toBe(STRINGERS_BRANDS.length);
    expect(brands.uniqueIds).toBe(brands.entries);
    expect(brands.problems).toEqual([]);
    // The registry gate behind checkSection is what makes the two new checks
    // part of `npm run check:indexes`, not just standalone functions.
    const report = checkCatalog();
    expect(report.problems).toEqual([]);
  });

  it("fails a ScreenBench or brand entry with a duplicate, a bad palette or an unknown family", () => {
    const sb = SCREENBENCH_STYLES[0];
    const sbReport = checkScreenbench([
      { ...sb, id: "sb-broken", appTypes: ["not-a-family"], colors: { ...sb.colors, brand: "red" } },
      { ...sb, id: "sb-broken" },
    ]);
    expect(sbReport.problems).toEqual(expect.arrayContaining([
      "sb-broken: unknown family not-a-family",
      "sb-broken: bad brand",
      "duplicate id sb-broken",
    ]));
    const brand = STRINGERS_BRANDS[0];
    const brandReport = checkStringersBrands([
      { ...brand, id: "brand-broken", appTypes: ["not-a-family"], colors: { ...brand.colors, ink: "#12345" } },
      { ...brand, id: "brand-broken" },
    ]);
    expect(brandReport.problems).toEqual(expect.arrayContaining([
      "brand-broken: unknown family not-a-family",
      "brand-broken: bad ink",
      "duplicate id brand-broken",
    ]));
  });

  it("fails a brand entry whose DESIGN.md is missing", () => {
    // Every brand's cardUrl is a local DESIGN.md, so the index can point at a
    // spec that was renamed or deleted. The structural check never reads the
    // file, so the design system would serve a dead card and the gate stayed
    // green; only the cn-* index verified its specs existed.
    const brand = STRINGERS_BRANDS[0];
    const report = checkStringersBrands([
      {
        ...brand,
        id: "brand-missing-spec",
        slug: "missing-spec",
        cardUrl: "community/design-md/missing-spec/DESIGN.md",
      },
    ]);
    expect(report.problems).toContain("brand-missing-spec: no DESIGN.md");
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

  it("keeps the generated cn index in sync with its DESIGN.md sources", () => {
    expect(checkCnIndexSync().problems).toEqual([]);
  });

  it("reports a cn index that drifted from its DESIGN.md sources", () => {
    const base = CN_STYLES[0];
    const stale = CN_STYLES.map((entry) => entry.id === base.id ? { ...entry, radius: { ...entry.radius, card: entry.radius.card + 2 } } : entry);
    expect(checkCnIndexSync(stale, CN_STYLES).problems).toEqual([`${base.id}: index out of date (radius)`]);
    expect(checkCnIndexSync([], CN_STYLES).problems).toContain(`${base.id}: missing from index`);
    expect(checkCnIndexSync(CN_STYLES, []).problems).toContain(`${base.id}: no DESIGN.md`);
  });

  it("reports drift in every generated cn field, not just a hand-listed subset", () => {
    // coverImage and cardPreview change when a spec's reference images are
    // regenerated, so a checker with a fixed field list would let them drift.
    const base = CN_STYLES[0];
    const stale = CN_STYLES.map((entry) => entry.id === base.id
      ? { ...entry, coverImage: "community/brand-references/thumbs/stale.png", cardPreview: "community/brand-references/previews/stale.avif" }
      : entry);
    expect(checkCnIndexSync(stale, CN_STYLES).problems).toEqual([
      `${base.id}: index out of date (cardPreview, coverImage)`,
    ]);
  });

  it("keeps the generated getdesign index in sync with its DESIGN.md sources", () => {
    expect(checkGetdesignIndexSync().problems).toEqual([]);
  });

  it("reports a getdesign index that drifted from its DESIGN.md sources", () => {
    // The getdesign generator owns radius/typeScale, but nothing compared the
    // committed index with its output: editing a spec without regenerating
    // left the stale entry in place, exactly the failure checkCnIndexSync
    // already catches for the cn-* index.
    const generated = buildGetdesignSystems();
    const withSpec = generated.find((entry) => entry.localSpec);
    const stale = Object.values(GETDESIGN_MD_SYSTEMS).map((entry) => entry.id === withSpec.id
      ? { ...entry, radius: { ...(entry.radius ?? {}), card: (entry.radius?.card ?? 0) + 2 } }
      : entry);
    expect(checkGetdesignIndexSync(stale, generated).problems).toEqual([`${withSpec.id}: index out of date (radius)`]);
    expect(checkGetdesignIndexSync([], generated).problems).toContain(`${withSpec.id}: missing from index`);
  });

  it("validates every palette role the semantic tokens read, not just the primary three", () => {
    // surfaceMuted, textMuted, divider, actionHover and actionText all resolve
    // through these roles; checking only paper/ink/brand let a bad soft, line
    // or brandHover reach the design system as an undefined or invalid colour.
    const base = CN_STYLES[0];
    const colors = { ...base.colors, brandHover: "#12345", line: "transparent" };
    delete colors.soft;
    const report = checkCn([{ ...base, id: "cn-palette", colors }]);
    expect(report.problems).toEqual(expect.arrayContaining([
      "cn-palette: bad soft",
      "cn-palette: bad line",
      "cn-palette: bad brandHover",
    ]));
  });

  it("validates every palette role of the Stringers and getdesign indexes too", () => {
    // checkCn was fixed to read all nine roles, but checkStringers and
    // checkGetdesign still tested only paper/ink/brand, so a malformed soft,
    // line or brandHover in either index passed the gate unnoticed.
    for (const [check, entries] of [[checkStringers, STRINGERS_STYLES], [checkGetdesign, GETDESIGN_MD_SYSTEMS]]) {
      const base = Object.values(entries)[0];
      const colors = { ...base.colors, brandHover: "#12345", line: "transparent" };
      delete colors.soft;
      const report = check([{ ...base, id: "broken-palette", colors }]);
      expect(report.problems).toEqual(expect.arrayContaining([
        "broken-palette: bad soft",
        "broken-palette: bad line",
        "broken-palette: bad brandHover",
      ]));
    }
  });

  it("requires a font on getdesign entries like the Stringers and cn checks", () => {
    // checkStringers and checkCn already reject a missing font, but
    // checkGetdesign did not: an entry without one reached the design system
    // with undefined typography while the other indexes stayed gated.
    const base = Object.values(GETDESIGN_MD_SYSTEMS)[0];
    const { font, ...withoutFont } = base;
    const report = checkGetdesign([{ ...withoutFont, id: "gd-no-font" }]);
    expect(report.problems).toContain("gd-no-font: no font");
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
