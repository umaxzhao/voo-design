import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

import CommunityStylesGallery from "../../src/canvas/components/community_styles_gallery.jsx";
import CommunityCoverImage from "../../src/canvas/components/community_cover_image.jsx";
import { COMMUNITY_STYLE_PRESETS } from "../../src/canvas/editor/design_system_presets.js";
import { BRAND_REFERENCE_SETS } from "../../src/canvas/brand_reference_sets.js";
import {
  buildGenerationIntent,
  designSystemOptions,
} from "../../src/canvas/components/welcome_dashboard/generation_intent.js";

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
    expect(html).toContain('data-style-kind="design-style"');

    const sbHtml = renderToStaticMarkup(<CommunityStylesGallery searchQuery="弥散冰玻" />);
    expect(sbHtml).toContain('data-testid="community-style-card-sb-aurora"');

    const brandHtml = renderToStaticMarkup(<CommunityStylesGallery searchQuery="Figma" />);
    expect(brandHtml).toContain('data-testid="community-style-card-brand-figma"');
    expect(brandHtml).toContain('data-style-kind="design-system"');
  });

  it("renders a small responsive cover instead of the full-size desktop image", () => {
    const figma = renderToStaticMarkup(<CommunityCoverImage style={{ id: "brand-figma" }} alt="" />);
    expect(figma).toContain("community/brand-references/thumbs/figma.png");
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
