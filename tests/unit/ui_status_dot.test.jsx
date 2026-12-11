import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusDot } from "../../src/canvas/components/ui/badge.jsx";

describe("StatusDot", () => {
  it("is a named graphic when it carries a label", () => {
    const html = renderToStaticMarkup(<StatusDot status="error" ariaLabel="Save failed" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Save failed"');
    expect(html).not.toContain('role="status"');
  });

  it("is hidden from assistive technology without a label", () => {
    const html = renderToStaticMarkup(<StatusDot status="active" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("aria-label");
  });
});
