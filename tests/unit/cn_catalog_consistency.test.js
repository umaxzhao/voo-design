import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { CN_STYLES } from "../../src/canvas/cn_styles_index.js";
import { CATALOG_DESIGN_SYSTEMS, CN_DESIGN_SYSTEMS } from "../../src/canvas/design_systems.js";
import { filterDesignSystems } from "../../src/canvas/components/settings_design_systems.jsx";
import { STRINGERS_APP_TYPES } from "../../src/canvas/stringers_styles_index.js";

const PUBLIC = resolve(__dirname, "../../public");
const fileFor = (path) => resolve(PUBLIC, path);

describe("cn style catalog consistency", () => {
  it("gives every style a 640 card preview that exists and is plumbed through", () => {
    for (const style of CN_STYLES) {
      expect(style.cardPreview, style.id).toBeTruthy();
      expect(existsSync(fileFor(style.cardPreview)), style.id).toBe(true);
      expect(CN_DESIGN_SYSTEMS[style.id]?.cardPreview, style.id).toBe(style.cardPreview);
    }
  });

  it("keeps the full-size references, cover and brand metadata for every style", () => {
    for (const style of CN_STYLES) {
      const mobile = `community/brand-references/${style.slug}-cn-mobile.avif`;
      const web = `community/brand-references/${style.slug}-cn-web.avif`;
      for (const path of [mobile, web, style.coverImage, style.designMdUrl]) {
        expect(existsSync(fileFor(path)), `${style.slug}: ${path}`).toBe(true);
      }
      expect(style.name && style.nameZh, style.slug).toBeTruthy();
      expect(style.tagline && style.taglineZh, style.slug).toBeTruthy();
      expect(style.colors.brand).toMatch(/^#[0-9A-Fa-f]{6}$/);
      const detailSources = (CN_DESIGN_SYSTEMS[style.id]?.previews ?? []).map((shot) => shot.src);
      expect(detailSources, style.slug).toContain(mobile);
      expect(detailSources, style.slug).toContain(web);
    }
  });

  it("registers every style in the catalog with a complete detail reference set", () => {
    for (const style of CN_STYLES) {
      expect(CATALOG_DESIGN_SYSTEMS[style.id], style.id).toBeTruthy();
      const previews = CN_DESIGN_SYSTEMS[style.id]?.previews ?? [];
      expect(previews.length, style.slug).toBeGreaterThanOrEqual(2);
      expect(new Set(previews.map((shot) => shot.label)).size, style.slug).toBe(previews.length);
      expect(previews.every((shot) => existsSync(fileFor(shot.src))), style.slug).toBe(true);
    }
  });

  it("is reachable by name, Chinese name, tagline and category in the gallery filter", () => {
    const systems = Object.values(CN_DESIGN_SYSTEMS);
    for (const style of CN_STYLES) {
      for (const query of [style.name, style.nameZh, style.tagline, style.taglineZh]) {
        const hits = filterDesignSystems(systems, { query });
        expect(hits.some((system) => system.id === style.id), `${style.slug}: ${query}`).toBe(true);
      }
      for (const type of style.appTypes ?? []) {
        const hits = filterDesignSystems(systems, { category: type });
        expect(hits.some((system) => system.id === style.id), `${style.slug}: category ${type}`).toBe(true);
      }
    }
  });

  it("matches Chinese substrings and ids case-insensitively", () => {
    const systems = Object.values(CN_DESIGN_SYSTEMS);
    expect(filterDesignSystems(systems, { query: "电竞" }).some((system) => system.id === "cn-esports")).toBe(true);
    expect(filterDesignSystems(systems, { query: "CN-ESPORTS" }).some((system) => system.id === "cn-esports")).toBe(true);
  });

  it("handles search edge cases", () => {
    const systems = Object.values(CN_DESIGN_SYSTEMS);
    const found = (query, extra = {}) => filterDesignSystems(systems, { query, ...extra }).some((system) => system.id === "cn-esports");
    expect(found("cn-esports"), "slug").toBe(true);
    expect(found("CN-ESPORTS"), "uppercase").toBe(true);
    expect(found("  电竞  "), "surrounding spaces").toBe(true);
    expect(found("电竞开黑"), "Chinese keyword").toBe(true);
    expect(found(".*"), "regex characters are literal").toBe(false);
    expect(found("("), "bracket").toBe(false);
    expect(found("电竞", { category: "dark-instrument" }), "category narrows").toBe(true);
    expect(found("电竞", { category: "brand-fintech-payments" }), "wrong category").toBe(false);
    expect(found("电竞", { mode: "light" }), "mode filter").toBe(false);
    expect(found(""), "empty query keeps the list").toBe(true);
  });

  it("filters the whole catalog in a few milliseconds per query", () => {
    const systems = Object.values(CATALOG_DESIGN_SYSTEMS);
    expect(systems.length).toBeGreaterThan(600);
    const started = performance.now();
    for (let i = 0; i < 100; i++) filterDesignSystems(systems, { query: "520" });
    const perCall = (performance.now() - started) / 100;
    expect(perCall).toBeLessThan(10);
  });

  it("returns exactly the systems that match each mode and category", () => {
    const systems = Object.values(CATALOG_DESIGN_SYSTEMS);
    const ids = (list) => list.map((system) => system.id).sort();
    for (const mode of ["light", "dark"]) {
      expect(ids(filterDesignSystems(systems, { mode })), mode).toEqual(ids(systems.filter((system) => system.mode === mode)));
    }
    for (const { slug } of STRINGERS_APP_TYPES) {
      expect(ids(filterDesignSystems(systems, { category: slug })), slug).toEqual(ids(systems.filter((system) => system.appTypes?.includes(slug))));
    }
    for (const mode of ["light", "dark"]) {
      for (const { slug } of STRINGERS_APP_TYPES.slice(0, 6)) {
        expect(ids(filterDesignSystems(systems, { mode, category: slug })), `${mode}/${slug}`)
          .toEqual(ids(systems.filter((system) => system.mode === mode && system.appTypes?.includes(slug))));
      }
    }
  });

  it("only returns search hits whose searchable fields contain the query", () => {
    const systems = Object.values(CATALOG_DESIGN_SYSTEMS);
    for (const query of ["520", "电竞", "会员", "wallet", "festival"]) {
      for (const hit of filterDesignSystems(systems, { query })) {
        const haystack = [hit.id, hit.name, hit.nameZh, hit.tagline, hit.taglineZh, hit.fits, hit.sourceName].filter(Boolean).join(" ").toLowerCase();
        expect(haystack, `${query} -> ${hit.id}`).toContain(query.toLowerCase());
      }
    }
  });

  it("maps every referenced reference image to exactly one style", () => {
    const owners = new Map();
    for (const style of CN_STYLES) {
      for (const path of [
        style.cardPreview,
        `community/brand-references/${style.slug}-cn-mobile.avif`,
        `community/brand-references/${style.slug}-cn-web.avif`,
      ]) {
        expect(owners.get(path), `${path} shared by ${owners.get(path)} and ${style.slug}`).toBeUndefined();
        owners.set(path, style.slug);
      }
    }
  });
});
