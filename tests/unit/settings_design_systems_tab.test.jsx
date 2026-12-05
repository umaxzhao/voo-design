// Polyfill window for the node test environment.
if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();
if (typeof globalThis.Element === "undefined") globalThis.Element = class Element {};

import React from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import SettingsDesignSystems, { filterDesignSystems } from "../../src/canvas/components/settings_design_systems.jsx";
import { listDesignSystems } from "../../src/canvas/editor/design_system_registry.js";
import { SETTINGS_TABS } from "../../src/canvas/components/settings_tabs.js";
import { loadLocale } from "../../src/shared/i18n.js";
import en from "../../src/shared/i18n/design-systems-en.js";
import zh from "../../src/shared/i18n/design-systems-zh.js";

describe("Design systems settings tab", () => {
  it("is not first and follows General, AI Assistant", () => {
    expect(SETTINGS_TABS.map((tab) => tab.id)).toEqual([
      "general",
      "assistant",
      "design-systems",
      "providers",
      "mcp-skills",
      "shortcuts",
    ]);
    expect(SETTINGS_TABS[0].id).not.toBe("design-systems");
  });

  it("has matching en and zh keys, all non-empty", () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const value of [...Object.values(en), ...Object.values(zh)]) expect(value.trim()).not.toBe("");
  });

  describe("rendering", () => {
    beforeAll(() => loadLocale("en"));

    it("lists the Stringers presets with category/mode/search filters and exposes Duplicate and Use", () => {
      const html = renderToStaticMarkup(<SettingsDesignSystems />);
      expect(html).toContain('data-testid="design-system-search"');
      expect(html).toContain('data-testid="design-system-mode-light"');
      expect(html).toContain('data-testid="design-system-mode-dark"');
      for (const slug of ["minimal-modern", "editorial-print", "dark-instrument", "playful-illustrated", "retro-tactile", "bold-graphic"]) {
        expect(html).toContain(`data-testid="design-system-cat-${slug}"`);
      }
      expect(html).toContain('data-testid="design-system-count"');
      expect(html).toContain("329 / 329");
      expect(html).toContain('data-testid="design-system-item-native"');
      expect(html).toContain('data-testid="design-system-more"');
      expect(html).toContain("Native");
      expect(html).toContain('href="https://stringers.io/styles/?s=native"');
      expect(html).toContain("DesignMD reference · Stringers");
      expect(html).toContain("Built-in");
      expect(html).toContain("Use for this document");
      expect(html).toContain("Duplicate");
      expect(html).not.toContain(">Rename<");
      expect(html).not.toContain(">Delete<");
      expect(html).toContain("Save as copy");
      expect(html).toContain('data-testid="design-token-panel"');
      // The systems are tabs; only the selected system's actions and editor render below them.
      expect(html).toContain('role="tablist"');
      expect(html.match(/role="tab"/g)).toHaveLength(10);
      expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
      expect(html.match(/role="tabpanel"/g)).toHaveLength(1);
      expect(html.match(/data-testid="design-token-panel"/g)).toHaveLength(1);
    });

    it("filters the 301 styles by category, color mode, and search query", () => {
      const all = listDesignSystems();
      const darkOnly = filterDesignSystems(all, { mode: "dark" });
      expect(darkOnly.length).toBeGreaterThan(100);
      expect(darkOnly.every((s) => s.mode === "dark")).toBe(true);

      const editorial = filterDesignSystems(all, { category: "editorial-print" });
      expect(editorial.length).toBeGreaterThan(0);
      expect(editorial.every((s) => s.appTypes?.includes("editorial-print"))).toBe(true);

      const matched = filterDesignSystems(all, { query: "native" });
      expect(matched.some((s) => s.id === "native")).toBe(true);
      expect(matched.length).toBeLessThan(all.length);
    });
  });
});
