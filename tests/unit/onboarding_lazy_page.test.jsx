import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import OnboardingLazyPage, {
  ONBOARDING_LAZY_PAGES,
  ONBOARDING_LAZY_PAGE_IDS,
  onboardingLazyLoader,
} from "../../src/canvas/components/onboarding/onboarding_lazy_page.jsx";
import { createResilientLoader } from "../../src/canvas/components/lazy_module.jsx";

const EXPECTED_PAGES = ["first-run", "guide"];

describe("onboarding lazy pages", () => {
  it("registers the first-run and guided onboarding chunks", () => {
    expect([...ONBOARDING_LAZY_PAGE_IDS].sort()).toEqual(EXPECTED_PAGES);
    for (const loader of Object.values(ONBOARDING_LAZY_PAGES)) {
      expect(loader).toBeTypeOf("function");
    }
  });

  it("does not select a chunk before its overlay opens", () => {
    expect(onboardingLazyLoader(false, "guide")).toBeNull();
    expect(onboardingLazyLoader(true, "guide")).toBe(
      ONBOARDING_LAZY_PAGES.guide,
    );
    expect(
      renderToStaticMarkup(
        <OnboardingLazyPage open={false} pageId="guide" />,
      ),
    ).toBe("");
  });

  it.each(ONBOARDING_LAZY_PAGE_IDS)(
    "retries the %s chunk after a first failure and caches success",
    async (pageId) => {
      const module = { default: () => pageId };
      const loader = vi
        .fn()
        .mockRejectedValueOnce(
          new Error(`Failed to fetch dynamically imported module: ${pageId}`),
        )
        .mockResolvedValueOnce(module);
      const load = createResilientLoader(loader);

      await expect(load()).rejects.toThrow(pageId);
      await expect(load()).resolves.toBe(module);
      // A resolved chunk is cached: no third import.
      await expect(load()).resolves.toBe(module);

      expect(loader).toHaveBeenCalledTimes(2);
    },
  );

  it("shares concurrent loads per onboarding page without mixing them", async () => {
    const loaders = new Map(
      ONBOARDING_LAZY_PAGE_IDS.map((pageId) => [
        pageId,
        vi.fn().mockResolvedValue({ default: () => pageId }),
      ]),
    );
    const loads = new Map(
      [...loaders].map(([pageId, loader]) => [
        pageId,
        createResilientLoader(loader),
      ]),
    );

    const results = await Promise.all(
      ONBOARDING_LAZY_PAGE_IDS.map((pageId) =>
        Promise.all([loads.get(pageId)(), loads.get(pageId)()]),
      ),
    );

    for (const [index, pageId] of ONBOARDING_LAZY_PAGE_IDS.entries()) {
      expect(results[index][0]).toBe(results[index][1]);
      expect(results[index][0].default()).toBe(pageId);
      expect(loaders.get(pageId)).toHaveBeenCalledTimes(1);
    }
    expect(new Set(results.map(([module]) => module)).size).toBe(
      ONBOARDING_LAZY_PAGE_IDS.length,
    );

    await Promise.all(ONBOARDING_LAZY_PAGE_IDS.map((pageId) => loads.get(pageId)()));
    for (const loader of loaders.values()) {
      expect(loader).toHaveBeenCalledTimes(1);
    }
  });
});
