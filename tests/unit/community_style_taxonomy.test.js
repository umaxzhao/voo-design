import { describe, expect, it, vi } from "vitest";
import { COMMUNITY_STYLE_PRESETS } from "../../src/canvas/editor/design_system_presets.js";
import {
  COMMUNITY_STYLE_KINDS,
  classifyCommunityStyle,
  countCommunityStylesByKind,
  filterCommunityStylesByKind,
  nextCommunityStyleKind,
  nextCommunityStyleKindIndex,
  readCommunityStyleKind,
  readCommunityStyleSort,
  communityStyleDisplayName,
  sortCommunityStyles,
  syncCommunityStyleFiltersToUrl,
  syncCommunityStyleKindToUrl,
  withCommunityStyleKind,
  withCommunityStyleSort,
} from "../../src/canvas/community_style_taxonomy.js";

/**
 * Independent expectation for the catalog: a style is a design system only
 * when its preview set carries a large artifact (desktop screen or kit).
 */
function expectedKind(style) {
  const labels = (style.previews ?? []).map((preview) => preview.label);
  return labels.some((label) => label === "Desktop" || label === "Kit")
    ? COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM
    : COMMUNITY_STYLE_KINDS.DESIGN_STYLE;
}

function countByKind(styles) {
  const counts = {
    [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 0,
    [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 0,
  };
  for (const style of styles) counts[classifyCommunityStyle(style)] += 1;
  return counts;
}

describe("community style taxonomy", () => {
  it("classifies every existing style from its assets", () => {
    const rows = COMMUNITY_STYLE_PRESETS.map((style) => ({
      id: style.id,
      actual: classifyCommunityStyle(style),
      expected: expectedKind(style),
    }));
    for (const row of rows) {
      expect(row.actual, `classification of ${row.id}`).toBe(row.expected);
    }

    // Full catalog: 651 styles -> 351 styles, 300 systems (22 cn styles included).
    expect(countByKind(COMMUNITY_STYLE_PRESETS)).toEqual({
      [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 351,
      [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 300,
    });

    // Per source: Stringers style cards, Stringers brand references, ScreenBench.
    const stringersStyles = COMMUNITY_STYLE_PRESETS.filter(
      (style) => !style.id.startsWith("brand-") && !style.id.startsWith("sb-"),
    );
    const stringersBrands = COMMUNITY_STYLE_PRESETS.filter((style) => style.id.startsWith("brand-"));
    const screenbenchStyles = COMMUNITY_STYLE_PRESETS.filter((style) => style.id.startsWith("sb-"));
    expect(stringersStyles).toHaveLength(323);
    expect(stringersBrands).toHaveLength(300);
    expect(screenbenchStyles).toHaveLength(28);
    expect(countByKind(stringersStyles)).toEqual({
      [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 323,
      [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 0,
    });
    expect(countByKind(stringersBrands)).toEqual({
      [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 0,
      [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 300,
    });
    expect(countByKind(screenbenchStyles)).toEqual({
      [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 28,
      [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 0,
    });

    // Spot checks across all three sources.
    const byId = new Map(COMMUNITY_STYLE_PRESETS.map((style) => [style.id, style]));
    expect(classifyCommunityStyle(byId.get("native"))).toBe(COMMUNITY_STYLE_KINDS.DESIGN_STYLE);
    expect(classifyCommunityStyle(byId.get("brand-figma"))).toBe(COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM);
    expect(classifyCommunityStyle(byId.get("brand-linear"))).toBe(COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM);
    expect(classifyCommunityStyle(byId.get("sb-aurora"))).toBe(COMMUNITY_STYLE_KINDS.DESIGN_STYLE);
  });

  it("reads asset metadata instead of names or ids", () => {
    expect(
      classifyCommunityStyle({
        id: "brand-like-name",
        previews: [{ label: "Phones", src: "community/whatever-mobile.png" }],
      }),
    ).toBe(COMMUNITY_STYLE_KINDS.DESIGN_STYLE);
    expect(
      classifyCommunityStyle({
        id: "style-like-name",
        previews: [
          { label: "Desktop", src: "community/whatever-desktop.png" },
          { label: "Phones", src: "community/whatever-mobile.png" },
        ],
      }),
    ).toBe(COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM);
    // A kit alone also documents a system; a lone card cover stays a style.
    expect(
      classifyCommunityStyle({ previews: [{ label: "Kit", src: "community/whatever/kit.png" }] }),
    ).toBe(COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM);
    expect(classifyCommunityStyle({ coverImage: "community/whatever-cover.webp" })).toBe(
      COMMUNITY_STYLE_KINDS.DESIGN_STYLE,
    );
    expect(classifyCommunityStyle({})).toBe(COMMUNITY_STYLE_KINDS.DESIGN_STYLE);
  });

  it("splits the gallery index into separately browseable lists", () => {
    const all = filterCommunityStylesByKind(COMMUNITY_STYLE_PRESETS, "all");
    const styles = filterCommunityStylesByKind(COMMUNITY_STYLE_PRESETS, "design-style");
    const systems = filterCommunityStylesByKind(COMMUNITY_STYLE_PRESETS, "design-system");

    expect(all.map((style) => style.id)).toEqual(COMMUNITY_STYLE_PRESETS.map((style) => style.id));
    expect(styles).toHaveLength(351);
    expect(systems).toHaveLength(300);
    expect(styles.every((style) => classifyCommunityStyle(style) === "design-style")).toBe(true);
    expect(systems.every((style) => classifyCommunityStyle(style) === "design-system")).toBe(true);

    // The two lists are disjoint and together cover the whole catalog.
    const styleIds = new Set(styles.map((style) => style.id));
    const systemIds = new Set(systems.map((style) => style.id));
    expect([...styleIds].filter((id) => systemIds.has(id))).toEqual([]);
    expect(styleIds.size + systemIds.size).toBe(all.length);
    // Filtering keeps catalog order, so the gallery pagination stays stable.
    expect(styles.map((style) => style.id)).toEqual(
      COMMUNITY_STYLE_PRESETS.filter((style) => expectedKind(style) === "design-style").map(
        (style) => style.id,
      ),
    );
  });

  it("reports no entry that contradicts its preview assets", () => {
    // The rules validated by the kind sampling: a phone-only style must not
    // carry a desktop image, and a design system needs both desktop and phone.
    const issues = COMMUNITY_STYLE_PRESETS.flatMap((style) => {
      const labels = (style.previews ?? []).map((preview) => preview.label);
      const hasDesktop = labels.some((label) => /desktop/i.test(label));
      const hasPhone = labels.some((label) => /phone/i.test(label));
      const kind = classifyCommunityStyle(style);
      const problems = [];
      if (kind === COMMUNITY_STYLE_KINDS.DESIGN_STYLE && hasDesktop) {
        problems.push("phone-only style has a desktop image");
      }
      if (kind === COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM && !hasDesktop) {
        problems.push("design system lacks a desktop image");
      }
      if (kind === COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM && !hasPhone) {
        problems.push("design system lacks a phone image");
      }
      return problems.map((problem) => `${style.id}: ${problem}`);
    });
    expect(issues).toEqual([]);
  });

  it("moves the kind selection with arrow keys, Home and End", () => {
    expect(nextCommunityStyleKind("all", "ArrowRight")).toBe("design-style");
    expect(nextCommunityStyleKind("design-style", "ArrowRight")).toBe("design-system");
    // Wrap in both directions.
    expect(nextCommunityStyleKind("design-system", "ArrowRight")).toBe("all");
    expect(nextCommunityStyleKind("all", "ArrowLeft")).toBe("design-system");
    expect(nextCommunityStyleKind("all", "ArrowDown")).toBe("design-style");
    expect(nextCommunityStyleKind("design-system", "ArrowUp")).toBe("design-style");
    expect(nextCommunityStyleKind("design-system", "Home")).toBe("all");
    expect(nextCommunityStyleKind("all", "End")).toBe("design-system");
    // Non-navigation keys and unknown kinds are ignored.
    expect(nextCommunityStyleKind("all", "Enter")).toBeNull();
    expect(nextCommunityStyleKind("all", " ")).toBeNull();
    expect(nextCommunityStyleKind("bogus", "ArrowRight")).toBeNull();

    expect(nextCommunityStyleKindIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextCommunityStyleKindIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextCommunityStyleKindIndex("Home", 1, 3)).toBe(0);
    expect(nextCommunityStyleKindIndex("End", 1, 3)).toBe(2);
    expect(nextCommunityStyleKindIndex("ArrowRight", 0, 0)).toBeNull();
    expect(nextCommunityStyleKindIndex("ArrowRight", -1, 3)).toBeNull();
    expect(nextCommunityStyleKindIndex("Enter", 1, 3)).toBeNull();
  });

  it("counts every kind for the filter chips", () => {
    expect(countCommunityStylesByKind(COMMUNITY_STYLE_PRESETS)).toEqual({
      all: 651,
      [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 351,
      [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 300,
    });
    expect(countCommunityStylesByKind([])).toEqual({
      all: 0,
      [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 0,
      [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 0,
    });
  });

  it("round-trips the selected kind through the URL query", () => {
    expect(readCommunityStyleKind("")).toBe("all");
    expect(readCommunityStyleKind("?styleKind=design-system")).toBe("design-system");
    expect(readCommunityStyleKind("?styleKind=design-style")).toBe("design-style");
    expect(readCommunityStyleKind("?styleKind=bogus")).toBe("all");
    expect(readCommunityStyleKind("?foo=1&styleKind=design-system")).toBe("design-system");

    expect(withCommunityStyleKind("", "design-style")).toBe("?styleKind=design-style");
    expect(withCommunityStyleKind("?foo=bar", "design-system")).toBe(
      "?foo=bar&styleKind=design-system",
    );
    // "all" removes the parameter and leaves every other query entry intact.
    expect(withCommunityStyleKind("?styleKind=design-style&foo=bar", "all")).toBe("?foo=bar");
    expect(withCommunityStyleKind("?foo=bar", "all")).toBe("?foo=bar");
    expect(readCommunityStyleKind(withCommunityStyleKind("?foo=1", "design-system"))).toBe(
      "design-system",
    );
  });

  it("round-trips the sort through the URL and sorts by the visible name", () => {
    expect(readCommunityStyleSort("")).toBe("newest");
    expect(readCommunityStyleSort("?styleSort=name-asc")).toBe("name-asc");
    expect(readCommunityStyleSort("?styleSort=bogus")).toBe("newest");
    expect(withCommunityStyleSort("?foo=1", "name-asc")).toBe("?foo=1&styleSort=name-asc");
    expect(withCommunityStyleSort("?styleSort=name-asc&foo=1", "newest")).toBe("?foo=1");

    const entries = [
      { id: "b", name: "Beta" },
      { id: "a", name: "Alpha" },
      { id: "d", name: "Delta" },
    ];
    // "Newest" is the catalog order; the records carry no timestamps.
    expect(sortCommunityStyles(entries, "newest").map((entry) => entry.id)).toEqual(["b", "a", "d"]);
    expect(sortCommunityStyles(entries, "name-asc").map((entry) => entry.id)).toEqual(["a", "b", "d"]);
    // The input is not mutated.
    expect(entries.map((entry) => entry.id)).toEqual(["b", "a", "d"]);
  });

  it("persists kind and sort together", () => {
    const location = { search: "?styleKind=design-style", pathname: "/canvas", hash: "#layer" };
    const history = { state: { from: "test" }, replaceState: vi.fn() };
    expect(
      syncCommunityStyleFiltersToUrl({ kind: "design-system", sort: "name-asc" }, location, history),
    ).toBe(true);
    expect(history.replaceState).toHaveBeenCalledWith(
      { from: "test" },
      "",
      "/canvas?styleKind=design-system&styleSort=name-asc#layer",
    );
    expect(syncCommunityStyleFiltersToUrl({}, location, history)).toBe(false);
  });

  it("keeps sorted pages stable and duplicate-free", () => {
    const sorted = sortCommunityStyles(COMMUNITY_STYLE_PRESETS, "name-asc", "en");
    const pages = [sorted.slice(0, 24), sorted.slice(24, 48), sorted.slice(48, 72)];
    const merged = pages.flat();
    const ids = merged.map((style) => style.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(merged).toEqual(sorted.slice(0, 72));
    const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
    for (let index = 1; index < merged.length; index += 1) {
      expect(
        collator.compare(
          communityStyleDisplayName(merged[index - 1], "en"),
          communityStyleDisplayName(merged[index], "en"),
        ),
        `${ids[index - 1]} before ${ids[index]}`,
      ).toBeLessThanOrEqual(0);
    }
  });

  it("writes the selected kind to the address bar without a history entry", () => {
    const location = { search: "?foo=1", pathname: "/canvas", hash: "#layer" };
    const history = { state: { from: "test" }, replaceState: vi.fn() };

    expect(syncCommunityStyleKindToUrl("design-system", location, history)).toBe(true);
    expect(history.replaceState).toHaveBeenCalledWith(
      { from: "test" },
      "",
      "/canvas?foo=1&styleKind=design-system#layer",
    );

    history.replaceState.mockClear();
    expect(
      syncCommunityStyleKindToUrl(
        "design-system",
        { ...location, search: "?foo=1&styleKind=design-system" },
        history,
      ),
    ).toBe(false);
    expect(history.replaceState).not.toHaveBeenCalled();
    // No browser (tests, workers): silently a no-op.
    expect(syncCommunityStyleKindToUrl("design-style", null, null)).toBe(false);
  });
});
