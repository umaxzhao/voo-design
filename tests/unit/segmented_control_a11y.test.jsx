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

function findAllByRole(node, role) {
  if (!node || typeof node !== "object") return [];
  const found = node.props?.role === role ? [node] : [];
  return React.Children.toArray(node.props?.children).reduce(
    (all, child) => all.concat(findAllByRole(child, role)),
    found,
  );
}

function press(element, key) {
  const focuses = [vi.fn(), vi.fn()];
  const event = {
    key,
    preventDefault: vi.fn(),
    currentTarget: {
      querySelectorAll: () => focuses.map((focus) => ({ focus })),
    },
  };
  element.props.onKeyDown?.(event);
  return { event, focuses };
}

describe("SegmentedControl keyboard", () => {
  const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];

  it.each([
    ["ArrowRight", "a", "b", 1],
    ["ArrowDown", "a", "b", 1],
    ["ArrowLeft", "a", "b", 1],
    ["ArrowUp", "b", "a", 0],
    ["Home", "b", "a", 0],
    ["End", "a", "b", 1],
  ])("moves selection and focus for %s from %s", (key, value, expected, focusIndex) => {
    const onChange = vi.fn();
    const tree = SegmentedControl({ value, options, onChange, label: "Mode" });
    const group = findAllByRole(tree, "radiogroup")[0];
    const { event, focuses } = press(group, key);

    expect(onChange).toHaveBeenCalledWith(expected);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(focuses[focusIndex]).toHaveBeenCalled();
    expect(focuses[1 - focusIndex]).not.toHaveBeenCalled();
  });

  it("leaves other keys alone", () => {
    const onChange = vi.fn();
    const tree = SegmentedControl({ value: "a", options, onChange, label: "Mode" });
    const { event, focuses } = press(findAllByRole(tree, "radiogroup")[0], "Enter");

    expect(onChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(focuses[0]).not.toHaveBeenCalled();
    expect(focuses[1]).not.toHaveBeenCalled();
  });

  it("ignores arrow keys while the group is disabled", () => {
    const onChange = vi.fn();
    const tree = SegmentedControl({ value: "a", options, onChange, label: "Mode", disabled: true });
    const { event } = press(findAllByRole(tree, "radiogroup")[0], "ArrowRight");

    expect(onChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
