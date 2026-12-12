import { describe, expect, it, vi } from "vitest";
import { createResilientLoader } from "../../src/canvas/components/lazy_module.jsx";
import {
  SETTINGS_LAZY_TABS,
  SETTINGS_LAZY_TAB_IDS,
} from "../../src/canvas/components/settings_lazy_tabs.js";

const EXPECTED_TABS = [
  "assistant",
  "design-systems",
  "mcp-skills",
  "providers",
  "remote-server",
];

describe("settings lazy tabs", () => {
  it("registers a stable loader for every on-demand settings tab", () => {
    expect([...SETTINGS_LAZY_TAB_IDS].sort()).toEqual(EXPECTED_TABS);
    for (const loader of Object.values(SETTINGS_LAZY_TABS)) {
      expect(loader).toBeTypeOf("function");
    }
  });

  it.each(SETTINGS_LAZY_TAB_IDS)(
    "retries the %s chunk after a first failure and caches success",
    async (tabId) => {
      const module = { default: () => tabId };
      const loader = vi
        .fn()
        .mockRejectedValueOnce(
          new Error(`Failed to fetch dynamically imported module: ${tabId}`),
        )
        .mockResolvedValueOnce(module);
      const load = createResilientLoader(loader);

      await expect(load()).rejects.toThrow(tabId);
      await expect(load()).resolves.toBe(module);
      // A resolved chunk is cached: no third import.
      await expect(load()).resolves.toBe(module);

      expect(loader).toHaveBeenCalledTimes(2);
    },
  );

  it("shares concurrent loads per tab without mixing different tabs", async () => {
    const loaders = new Map(
      SETTINGS_LAZY_TAB_IDS.map((tabId) => [
        tabId,
        vi.fn().mockResolvedValue({ default: () => tabId }),
      ]),
    );
    const loads = new Map(
      [...loaders].map(([tabId, loader]) => [
        tabId,
        createResilientLoader(loader),
      ]),
    );

    const results = await Promise.all(
      SETTINGS_LAZY_TAB_IDS.map((tabId) =>
        Promise.all([loads.get(tabId)(), loads.get(tabId)()]),
      ),
    );

    for (const [index, tabId] of SETTINGS_LAZY_TAB_IDS.entries()) {
      expect(results[index][0]).toBe(results[index][1]);
      expect(results[index][0].default()).toBe(tabId);
      expect(loaders.get(tabId)).toHaveBeenCalledTimes(1);
    }
    expect(new Set(results.map(([module]) => module)).size).toBe(
      SETTINGS_LAZY_TAB_IDS.length,
    );

    await Promise.all(SETTINGS_LAZY_TAB_IDS.map((tabId) => loads.get(tabId)()));
    for (const loader of loaders.values()) {
      expect(loader).toHaveBeenCalledTimes(1);
    }
  });
});
