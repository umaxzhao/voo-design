// The code-export dialog's Format and Scope pickers are radiogroups, so the
// APG radio pattern applies: one radio owns the Tab stop (roving tabindex) and
// the arrow keys move selection and focus, Home/End jump to the ends, and a
// disabled radio never becomes a Tab stop or receives focus. Before this test
// every radio was a Tab stop and no key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { CodeExportRadioGroup } from "../../src/canvas/components/editor_code_export_dialog.jsx";

const formats = [
  { value: "html", label: "HTML + Tailwind" },
  { value: "react", label: "React" },
  { value: "css", label: "Plain CSS" },
];

function findAllByRole(node, role) {
  if (!node || typeof node !== "object") return [];
  const found = node.props?.role === role ? [node] : [];
  return React.Children.toArray(node.props?.children).reduce(
    (all, child) => all.concat(findAllByRole(child, role)),
    found,
  );
}

const radioTags = (html) => html.match(/<button\b[^>]*role="radio"[^>]*>/g) ?? [];

function press(element, key, radioCount = 3) {
  const focuses = Array.from({ length: radioCount }, () => vi.fn());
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

const renderGroup = (overrides = {}) =>
  CodeExportRadioGroup({
    label: "Format",
    value: "html",
    options: formats,
    onChange: () => {},
    ...overrides,
  });

describe("CodeExportRadioGroup", () => {
  it("keeps a single roving tab stop on the checked radio", () => {
    const tags = radioTags(renderToStaticMarkup(renderGroup({ value: "react" })));
    expect(tags).toHaveLength(3);
    const tabbable = tags.filter((tag) => tag.includes('tabindex="0"'));
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toContain('aria-checked="true"');
  });

  it("falls back to the first enabled radio when the checked one is disabled", () => {
    const options = [
      { value: "selection", label: "Selection", disabled: true },
      { value: "page", label: "Page" },
    ];
    const tags = radioTags(
      renderToStaticMarkup(
        renderGroup({ value: "selection", options }),
      ),
    );
    expect(tags[0]).toContain('tabindex="-1"');
    expect(tags[0]).toContain("disabled");
    expect(tags[1]).toContain('tabindex="0"');
  });

  it.each([
    ["ArrowRight", "html", 1],
    ["ArrowDown", "css", 0],
    ["ArrowLeft", "html", 2],
    ["ArrowUp", "react", 0],
    ["Home", "react", 0],
    ["End", "html", 2],
  ])("moves selection and focus for %s from %s", (key, value, focusIndex) => {
    const onChange = vi.fn();
    const tree = renderGroup({ value, onChange });
    const { event, focuses } = press(findAllByRole(tree, "radiogroup")[0], key);

    expect(onChange).toHaveBeenCalledWith(formats[focusIndex].value);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(focuses[focusIndex]).toHaveBeenCalled();
  });

  it("skips a disabled radio instead of selecting or focusing it", () => {
    const onChange = vi.fn();
    const options = [
      { value: "page", label: "Page" },
      { value: "selection", label: "Selection", disabled: true },
    ];
    const tree = renderGroup({ value: "page", options, onChange });
    const { event, focuses } = press(
      findAllByRole(tree, "radiogroup")[0],
      "ArrowRight",
      2,
    );

    expect(onChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(focuses.every((focus) => !focus.mock.calls.length)).toBe(true);
  });

  it("leaves other keys alone", () => {
    const onChange = vi.fn();
    const tree = renderGroup({ onChange });
    const { event, focuses } = press(findAllByRole(tree, "radiogroup")[0], "Enter");

    expect(onChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(focuses.every((focus) => !focus.mock.calls.length)).toBe(true);
  });
});
