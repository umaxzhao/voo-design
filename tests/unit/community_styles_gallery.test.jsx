import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

import CommunityStylesGallery from "../../src/canvas/components/community_styles_gallery.jsx";
import {
  buildGenerationIntent,
  designSystemOptions,
} from "../../src/canvas/components/welcome_dashboard/generation_intent.js";

describe("CommunityStylesGallery & Stringers prompt integration", () => {
  it("renders the 6-category vertical phone-stage gallery with mode filter and 329 styles count", () => {
    const html = renderToStaticMarkup(<CommunityStylesGallery searchQuery="" />);
    expect(html).toContain('data-testid="community-styles-gallery"');
    expect(html).toContain('data-testid="community-style-stage"');
    expect(html).toContain("329 / 329");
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

    const sbHtml = renderToStaticMarkup(<CommunityStylesGallery searchQuery="弥散冰玻" />);
    expect(sbHtml).toContain('data-testid="community-style-card-sb-aurora"');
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
