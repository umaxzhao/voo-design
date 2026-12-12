import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import VooBrandLogo from "../../src/canvas/components/voo_brand_logo.jsx";

describe("VooBrandLogo", () => {
  it("is decorative: hidden from assistive technology", () => {
    const html = renderToStaticMarkup(<VooBrandLogo />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("<title");
  });
});
