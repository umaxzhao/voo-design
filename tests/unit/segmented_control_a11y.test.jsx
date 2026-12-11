import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({ useI18n: () => ({ t: (key) => key, locale: "en" }) }));

import { SegmentedControl } from "../../src/canvas/components/ui/segmented_control.jsx";

describe("SegmentedControl", () => {
  const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];

  it("is a labelled radiogroup with one checked radio", () => {
    const html = renderToStaticMarkup(<SegmentedControl value="a" options={options} onChange={() => {}} label="Mode" />);
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-label="Mode"');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  });

  it("keeps a roving tabindex: only the checked radio is tabbable", () => {
    const html = renderToStaticMarkup(<SegmentedControl value="b" options={options} onChange={() => {}} label="Mode" />);
    const radios = html.match(/<button[^>]*role="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(2);
    expect(radios[0]).toContain('tabindex="-1"');
    expect(radios[1]).toContain('tabindex="0"');
  });
});
