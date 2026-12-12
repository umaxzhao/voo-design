import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Toggle from "../../src/canvas/components/toggle.jsx";
import { InlineToggle } from "../../src/canvas/components/editor_controls.jsx";

describe("shared switch implementation", () => {
  it("renders the canonical Switch in both wrappers", () => {
    const onChange = vi.fn();
    const toggle = renderToStaticMarkup(<Toggle checked={false} onChange={onChange} label="Grid" />);
    const inline = renderToStaticMarkup(<InlineToggle label="Grid" checked onChange={onChange} />);
    for (const html of [toggle, inline]) {
      expect(html).toContain('role="switch"');
      expect(html).toContain('aria-label="Grid"');
      expect(html).not.toContain('type="checkbox"');
      expect(html).not.toContain("peer-checked");
    }
    expect(toggle).toContain('aria-checked="false"');
    expect(inline).toContain('aria-checked="true"');
  });
});
