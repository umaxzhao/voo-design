import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({ useI18n: () => ({ t: (key) => key, locale: "en" }) }));

import { IconButton } from "../../src/canvas/components/ui/button.jsx";

describe("IconButton", () => {
  it("keeps a clean wrapper class and names the button", () => {
    const html = renderToStaticMarkup(
      <IconButton ariaLabel="Delete layer" title="Delete">
        <span aria-hidden="true">x</span>
      </IconButton>,
    );
    expect(html).not.toContain("`");
    expect(html).toContain("shrink-0");
    expect(html).toContain('aria-label="Delete layer"');
    expect(html).toContain('title="Delete"');
  });

  it("falls back to the title when no aria label is given", () => {
    const html = renderToStaticMarkup(<IconButton title="Close"><span aria-hidden="true">x</span></IconButton>);
    expect(html).toContain('aria-label="Close"');
  });
});
