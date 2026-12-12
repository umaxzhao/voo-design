// The export-range picker is a radiogroup, so the APG radio pattern applies:
// one radio is a Tab stop (roving tabindex) and the arrow keys move selection
// and focus, with Home/End jumping to the ends. Radios that are disabled (the
// selection range with nothing selected, everything while exporting) must be
// skipped instead of receiving focus or selection. Before this test every
// enabled radio was a Tab stop and no key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { ExportRangeToggle } from "../../src/canvas/components/editor_export_dialog.jsx";

const t = (key) => key;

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

const renderToggle = (overrides = {}) => (
  <ExportRangeToggle
    range="frame"
    onRange={() => {}}
    selectedCount={1}
    slicesCount={0}
    t={t}
    {...overrides}
  />
);

describe("ExportRangeToggle", () => {
  it("keeps a single roving tab stop on the checked radio", () => {
    const html = renderToStaticMarkup(renderToggle({ range: "selection" }));
    const tags = radioTags(html);
    expect(tags).toHaveLength(2);
    const tabbable = tags.filter((tag) => tag.includes('tabindex="0"'));
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toContain('aria-checked="true"');
  });

  it("lists slices only when the document has slices", () => {
    expect(radioTags(renderToStaticMarkup(renderToggle()))).toHaveLength(2);
    expect(radioTags(renderToStaticMarkup(renderToggle({ slicesCount: 2 })))).toHaveLength(3);
    expect(
      radioTags(renderToStaticMarkup(renderToggle({ slicesCount: 2, htmlProject: true }))),
    ).toHaveLength(2);
  });

  it("falls back to the first enabled radio when the range is disabled", () => {
    const html = renderToStaticMarkup(
      renderToggle({ range: "selection", selectedCount: 0 }),
    );
    const tags = radioTags(html);
    expect(tags[0]).toContain('tabindex="0"');
    expect(tags[1]).toContain('tabindex="-1"');
    expect(tags[1]).toContain("disabled");
  });

  it.each([
    ["ArrowRight", "frame", 1],
    ["ArrowDown", "frame", 1],
    ["ArrowLeft", "frame", 2],
    ["ArrowUp", "selection", 0],
    ["Home", "slices", 0],
    ["End", "frame", 2],
  ])("moves selection and focus for %s from %s", (key, range, focusIndex) => {
    const onRange = vi.fn();
    const tree = ExportRangeToggle({
      range,
      onRange,
      selectedCount: 1,
      slicesCount: 1,
      t,
    });
    const group = findAllByRole(tree, "radiogroup")[0];
    const { event, focuses } = press(group, key);

    expect(onRange).toHaveBeenCalledWith(["frame", "selection", "slices"][focusIndex]);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(focuses[focusIndex]).toHaveBeenCalled();
  });

  it("skips disabled radios instead of selecting them", () => {
    const onRange = vi.fn();
    const tree = ExportRangeToggle({
      range: "frame",
      onRange,
      selectedCount: 0,
      slicesCount: 0,
      t,
    });
    const { event, focuses } = press(
      findAllByRole(tree, "radiogroup")[0],
      "ArrowRight",
    );

    expect(onRange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(focuses.every((focus) => !focus.mock.calls.length)).toBe(true);
  });

  it("leaves other keys alone", () => {
    const onRange = vi.fn();
    const tree = ExportRangeToggle({
      range: "frame",
      onRange,
      selectedCount: 1,
      slicesCount: 0,
      t,
    });
    const { event, focuses } = press(findAllByRole(tree, "radiogroup")[0], "Enter");

    expect(onRange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(focuses.every((focus) => !focus.mock.calls.length)).toBe(true);
  });
});
