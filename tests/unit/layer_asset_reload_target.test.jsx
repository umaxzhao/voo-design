// The reload affordance for a failed layer bitmap is the only way to retry that
// asset from the Layers row, but it was 16x28, below the 24x24 minimum of
// WCAG 2.5.8. The row around it is already tall enough for a wider target.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

vi.mock("../../src/canvas/editor/bitmap_cache.js", () => ({
  isAssetFailed: () => true,
  retryAssetLoad: vi.fn(),
}));

import LayerAssetReload from "../../src/canvas/components/editor_layer_asset_reload.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("layer asset reload target", () => {
  it("gives the failed-asset reload action at least 24x24", () => {
    const html = renderToStaticMarkup(<LayerAssetReload assetKey="asset-1" />);
    const tag = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      button.includes('aria-label="editor.assets.reloadAsset"'),
    );
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});
