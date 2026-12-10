import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

import CommunityStylesGallery from "../../src/canvas/components/community_styles_gallery.jsx";
import CommunityCoverImage, { RetryableImage } from "../../src/canvas/components/community_cover_image.jsx";
import { COMMUNITY_STYLE_PRESETS } from "../../src/canvas/editor/design_system_presets.js";
import { BRAND_REFERENCE_SETS } from "../../src/canvas/brand_reference_sets.js";
import { sortCommunityStyles } from "../../src/canvas/community_style_taxonomy.js";
import {
  buildGenerationIntent,
  designSystemOptions,
} from "../../src/canvas/components/welcome_dashboard/generation_intent.js";

/** Render with a temporary browser location so the URL-restored filter is exercised. */
function renderWithLocation(search, element) {
  const hadLocation = Object.prototype.hasOwnProperty.call(globalThis, "location");
  const previousLocation = globalThis.location;
  const hadHistory = Object.prototype.hasOwnProperty.call(globalThis, "history");
  const previousHistory = globalThis.history;
  const replaceState = vi.fn();
  globalThis.location = { search, pathname: "/canvas", hash: "" };
  globalThis.history = { state: null, replaceState };
  try {
    return { html: renderToStaticMarkup(element), replaceState };
  } finally {
    if (hadLocation) globalThis.location = previousLocation;
    else delete globalThis.location;
    if (hadHistory) globalThis.history = previousHistory;
    else delete globalThis.history;
  }
}

describe("CommunityStylesGallery & Stringers prompt integration", () => {
  it("renders the vertical phone-stage gallery with mode filter and 629 styles count", () => {
    const html = renderToStaticMarkup(<CommunityStylesGallery searchQuery="" />);
    expect(html).toContain('data-testid="community-styles-gallery"');
    expect(html).toContain('data-testid="community-style-stage"');
    expect(html).toMatch(/\d+ \/ \d+/);
    expect(html).toContain('data-testid="community-style-card-native"');
    expect(html).toContain('data-testid="community-style-mode-light"');
    expect(html).toContain('data-testid="community-style-mode-dark"');
    for (const slug of [
      "minimal-modern",
      "editorial-print",
      "dark-instrument",
      "playful-illustrated",
      "retro-tactile",
      "bold-graphic",
    ]) {
      expect(html).toContain(`data-testid="community-style-cat-${slug}"`);
    }
    expect(html).toContain('data-testid="community-styles-load-more"');
    expect(html).toContain('data-testid="community-style-cat-brand-dev-ai"');
    expect(html).toContain('data-testid="community-style-kind-all"');
    expect(html).toContain('data-testid="community-style-kind-design-style"');
    expect(html).toContain('data-testid="community-style-kind-design-system"');
    expect(html).toContain('data-testid="community-style-sort-newest"');
    expect(html).toContain('data-testid="community-style-sort-name-asc"');
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="community-style-sort-newest"/);
    expect(html).toContain('role="group" aria-label="welcome.community.styleKinds"');
    // Roving tabindex + pressed state: only the selected chip is in the tab order.
    expect(html).toMatch(
      /aria-pressed="true"[^>]*tabindex="0"[^>]*data-testid="community-style-kind-all"/,
    );
    expect(html).toMatch(
      /aria-pressed="false"[^>]*tabindex="-1"[^>]*data-testid="community-style-kind-design-style"/,
    );
    expect(html).toMatch(
      /aria-pressed="false"[^>]*tabindex="-1"[^>]*data-testid="community-style-kind-design-system"/,
    );
    expect(html).toMatch(/data-testid="community-style-kind-all"[^>]*focus-visible:ring-1/);
    expect(html).toContain('data-testid="community-cover-placeholder"');
    expect(html).toMatch(/loading="lazy"/);
    expect(html).toMatch(/decoding="async"/);
    expect(html).toContain("aspect-[4/5]");
    expect(html).toContain('data-style-kind="design-style"');
    expect(html).toContain("welcome.community.styleKindDesignStyle (329)");
    expect(html).toContain("welcome.community.styleKindDesignSystem (300)");
    expect(html).toMatch(/data-testid="community-style-kind-all"[^>]*data-count="629"/);
    expect(html).toMatch(/data-testid="community-style-kind-design-style"[^>]*data-count="329"/);
    expect(html).toMatch(/data-testid="community-style-kind-design-system"[^>]*data-count="300"/);

    const sbHtml = renderToStaticMarkup(<CommunityStylesGallery searchQuery="弥散冰玻" />);
    expect(sbHtml).toContain('data-testid="community-style-card-sb-aurora"');

    const brandHtml = renderToStaticMarkup(<CommunityStylesGallery searchQuery="Figma" />);
    expect(brandHtml).toContain('data-testid="community-style-card-brand-figma"');
    expect(brandHtml).toContain('data-style-kind="design-system"');
  });

  it("restores the selected kind from the URL query", () => {
    const { html } = renderWithLocation(
      "?styleKind=design-system",
      <CommunityStylesGallery searchQuery="" />,
    );
    expect(html).toContain("300 / 629");
    expect(html).toMatch(
      /aria-pressed="true"[^>]*tabindex="0"[^>]*data-testid="community-style-kind-design-system"/,
    );
    expect(html).toMatch(
      /aria-pressed="false"[^>]*tabindex="-1"[^>]*data-testid="community-style-kind-all"/,
    );
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="community-style-kind-design-system"/);
    expect(html).toContain('data-testid="community-style-card-brand-apple"');
    expect(html).not.toContain('data-testid="community-style-card-native"');

    // Unknown values fall back to the full list instead of hiding everything.
    const fallback = renderWithLocation(
      "?styleKind=bogus",
      <CommunityStylesGallery searchQuery="" />,
    ).html;
    expect(fallback).toContain("629 / 629");
  });

  it("explains an empty kind filter", () => {
    const noSystems = renderWithLocation(
      "?styleKind=design-system",
      <CommunityStylesGallery searchQuery="弥散冰玻" />,
    ).html;
    expect(noSystems).toContain('data-testid="community-styles-empty"');
    expect(noSystems).toContain("welcome.community.noDesignSystems");

    const noStyles = renderWithLocation(
      "?styleKind=design-style",
      <CommunityStylesGallery searchQuery="Figma" />,
    ).html;
    expect(noStyles).toContain('data-testid="community-styles-empty"');
    expect(noStyles).toContain("welcome.community.noDesignStyles");
  });

  it("keeps the image box stable with lazy loading and a loading placeholder", () => {
    const html = renderToStaticMarkup(
      <RetryableImage
        src="community/brand-references/thumbs/figma.png"
        srcSet="community/brand-references/thumbs/webp/figma-320.webp 320w"
        sizes="320px"
        alt=""
        loading="lazy"
        decoding="async"
        className="aspect-video w-full object-cover"
      />,
    );
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).toContain('data-testid="community-cover-placeholder"');
    expect(html).not.toContain('data-testid="community-cover-fallback"');
  });

  it("keeps chip counts in step with the search and restores the sort from the URL", () => {
    const searched = renderToStaticMarkup(<CommunityStylesGallery searchQuery="Figma" />);
    expect(searched).toMatch(/data-testid="community-style-kind-all"[^>]*data-count="1"/);
    expect(searched).toMatch(/data-testid="community-style-kind-design-style"[^>]*data-count="0"/);
    expect(searched).toMatch(/data-testid="community-style-kind-design-system"[^>]*data-count="1"/);

    const { html } = renderWithLocation(
      "?styleSort=name-asc",
      <CommunityStylesGallery searchQuery="" />,
    );
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="community-style-sort-name-asc"/);
    const firstByName = sortCommunityStyles(COMMUNITY_STYLE_PRESETS, "name-asc", "en")[0];
    expect(html).toContain(`data-testid="community-style-card-${firstByName.id}"`);
  });

  it("offers Clear filters in the empty state", () => {
    const html = renderToStaticMarkup(<CommunityStylesGallery searchQuery="no-such-style-xyz" />);
    expect(html).toContain('data-testid="community-styles-empty"');
    expect(html).toContain('data-testid="community-styles-clear-filters"');
    expect(html).toContain("welcome.community.reset");
  });

  it("renders a small responsive cover instead of the full-size desktop image", () => {
    const figma = renderToStaticMarkup(<CommunityCoverImage style={{ id: "brand-figma" }} alt="" />);
    expect(figma).toContain("community/brand-references/thumbs/figma.png");
    expect(figma).toContain('data-testid="community-cover-placeholder"');
    expect(figma).toContain("community/brand-references/thumbs/webp/figma-320.webp 320w");
    expect(figma).toContain("community/brand-references/thumbs/webp/figma-640.webp 640w");
    expect(figma).toContain('sizes="(min-width: 768px) 320px, 45vw"');
    // The full set, kit included, belongs to the dialog, not the grid.
    expect(figma).not.toContain("community/brand-references/figma-desktop.png");
    expect(figma).not.toContain("community/brands/figma/kit.png");
    const linear = renderToStaticMarkup(<CommunityCoverImage style={{ id: "brand-linear" }} alt="" />);
    expect(linear).toContain("community/brand-references/thumbs/linear.png");
  });

  it("wires the brand catalog into the community styles", () => {
    const brands = COMMUNITY_STYLE_PRESETS.filter((style) => String(style.id).startsWith("brand-"));
    expect(brands.length).toBeGreaterThan(250);
    const figma = brands.find((style) => style.id === "brand-figma");
    expect(figma?.coverImage).toBe("community/brand-references/thumbs/figma.png");
    expect(figma?.previews?.length).toBeGreaterThan(0);
  });

  it("lists desktop, phones and kit in the style dialog", () => {
    const set = BRAND_REFERENCE_SETS.figma;
    expect(set.coverImage).toBe("community/brand-references/thumbs/figma.png");
    expect(set.coverImageSrcSet).toContain("thumbs/webp/figma-320.webp 320w");
    expect(set.coverImageSrcSet).toContain("thumbs/webp/figma-640.webp 640w");
    expect(set.previews.map((shot) => shot.label)).toEqual(["Desktop", "Phones", "Kit"]);
    expect(BRAND_REFERENCE_SETS.linear.previews.map((shot) => shot.label)).toEqual(["Desktop", "Phones", "Kit"]);
    expect(Object.keys(BRAND_REFERENCE_SETS).length).toBeGreaterThan(250);
  });

  it("injects the selected Stringers style DESIGN.md automatically when the user sends a short prompt", () => {
    const intent = buildGenerationIntent({
      prompt: "Design a daily sunrise and weather home screen",
      designSystemId: "native",
      designMdOverride: "# Native Full DESIGN.md\nUse clear frosted glass cards.",
      locale: "en",
    });

    expect(intent.designSystemId).toBe("native");
    expect(intent.designSystemName).toBe("Native");
    expect(intent.designSystemContract.designMd).toBe("# Native Full DESIGN.md\nUse clear frosted glass cards.");
    expect(intent.prompt).toContain("Design a daily sunrise and weather home screen");
    expect(intent.prompt).toContain("Design system — Native:");
    expect(intent.prompt).toContain("# Native Full DESIGN.md");

    const options = designSystemOptions((k) => k, "native");
    expect(options.some((o) => o.id === "native" && o.label === "Native")).toBe(true);
  });
});
