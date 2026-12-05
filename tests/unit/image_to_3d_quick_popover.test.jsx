import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "zh" }),
}));

import ImageTo3dQuickPopover from "../../src/canvas/components/image_to_3d_quick_popover.jsx";

describe("ImageTo3dQuickPopover", () => {
  it("uses the currently selected object automatically with no file upload control", () => {
    const html = renderToStaticMarkup(
      <ImageTo3dQuickPopover
        node={{ id: "n1", kind: "image", name: "Anubis", dataUrl: "data:image/png;base64,AA==" }}
        onGenerate={() => {}}
        onOpenSettings={() => {}}
      />,
    );
    expect(html).toContain('data-testid="image-to-3d-quick-popover"');
    expect(html).toContain("Anubis");
    expect(html).toContain('src="data:image/png;base64,AA=="');
    expect(html).not.toContain('type="file"');
    expect(html).toContain('data-testid="image-to-3d-mode-shape"');
    expect(html).toContain('data-testid="image-to-3d-mode-generate"');
    expect(html).toContain('data-testid="image-to-3d-quality-fast"');
    expect(html).toContain('data-testid="image-to-3d-quality-standard"');
    expect(html).toContain('data-testid="image-to-3d-quality-high"');
    expect(html).toContain('data-testid="image-to-3d-quick-submit"');
  });
});
