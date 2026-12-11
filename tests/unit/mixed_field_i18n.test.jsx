// The mixed multi-selection field is shared by every inspector section that can
// show disagreeing values. Its placeholder and fallback accessible name were
// hardcoded English, so a Chinese UI still read "Mixed" / "Mixed %".
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => {
  const dictionary = {
    "editor.props.mixed": "混合",
    "editor.props.mixedValues": "所选图层的属性值不一致",
    "editor.props.mixedValuesEditable": "多选值不同 — 输入一个值可统一应用到所有选中图层",
  };
  return {
    useI18n: () => ({
      t: (key) => dictionary[key] ?? key,
      locale: "zh",
      toggleLocale: () => {},
    }),
  };
});

import MixedField from "../../src/canvas/components/editor_properties/mixed_field.jsx";

describe("mixed field placeholder localisation", () => {
  it("localises the editable placeholder, with and without a suffix", () => {
    const plain = renderToStaticMarkup(
      <MixedField label="W" onValueChange={() => {}} />,
    );
    expect(plain).toContain('placeholder="混合"');

    const suffixed = renderToStaticMarkup(
      <MixedField label="Opacity" suffix="%" onValueChange={() => {}} />,
    );
    expect(suffixed).toContain('placeholder="混合 %"');
  });

  it("localises the read-only value and the fallback accessible name", () => {
    const readOnly = renderToStaticMarkup(<MixedField label="W" />);
    expect(readOnly).toContain("混合");
    expect(readOnly).not.toContain("Mixed");

    const editable = renderToStaticMarkup(
      <MixedField label={<span>W</span>} onValueChange={() => {}} />,
    );
    expect(editable).toContain('aria-label="混合"');
  });
});
