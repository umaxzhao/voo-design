// The dodge/burn tonal range picker and the sponge direction picker are
// radiogroups, so the APG radio pattern applies: one radio per group is a Tab
// stop (roving tabindex) and the arrow keys move selection and focus, wrapping
// at the ends, with Home/End jumping to the ends. Before this test every radio
// was a Tab stop and no arrow key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
}));

import BrushRetouchControls from "../../src/canvas/components/editor_properties/brush_retouch_controls.jsx";

const TONAL_RANGES = ["shadows", "midtones", "highlights"];
const SPONGE_MODES = [true, false];

const radioTags = (html) => html.match(/<button\b[^>]*role="radio"[^>]*>/g) ?? [];

function findAllByRole(node, role) {
  if (!node || typeof node !== "object") return [];
  const found = node.props?.role === role ? [node] : [];
  return React.Children.toArray(node.props?.children).reduce(
    (all, child) => all.concat(findAllByRole(child, role)),
    found,
  );
}

const tonalProps = (overrides = {}) => ({
  isDodgeBurn: true,
  brushTonalRange: "midtones",
  onBrushTonalRange: () => {},
  ...overrides,
});

const spongeProps = (overrides = {}) => ({
  isSponge: true,
  brushSaturating: true,
  onBrushSaturating: () => {},
  ...overrides,
});

function press(element, key, { count = 1 } = {}) {
  const focuses = Array.from({ length: count }, () => vi.fn());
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

describe("brush retouch radio groups", () => {
  it("keeps one Tab stop per group, on the checked radio", () => {
    const html = renderToStaticMarkup(
      <BrushRetouchControls {...tonalProps({ isSponge: true, onBrushSaturating: () => {} })} />,
    );
    const tags = radioTags(html);
    const tabStops = tags.filter((tag) => /tabindex="0"/.test(tag));

    expect(tags).toHaveLength(TONAL_RANGES.length + SPONGE_MODES.length);
    expect(tabStops).toHaveLength(2);
    expect(
      tabStops.filter((tag) => /aria-checked="true"/.test(tag)),
    ).toHaveLength(2);
  });

  it.each([
    ["ArrowRight", "midtones", "highlights", 2],
    ["ArrowDown", "midtones", "highlights", 2],
    ["ArrowRight", "highlights", "shadows", 0],
    ["ArrowLeft", "midtones", "shadows", 0],
    ["ArrowUp", "shadows", "highlights", 2],
    ["ArrowLeft", "shadows", "highlights", 2],
    ["Home", "highlights", "shadows", 0],
    ["End", "shadows", "highlights", 2],
  ])("moves the tonal range on %s from %s", (key, from, to, focusIndex) => {
    const onBrushTonalRange = vi.fn();
    const [group] = findAllByRole(
      BrushRetouchControls(
        tonalProps({ brushTonalRange: from, onBrushTonalRange }),
      ),
      "radiogroup",
    );
    const { event, focuses } = press(group, key, { count: TONAL_RANGES.length });

    expect(onBrushTonalRange).toHaveBeenCalledWith(to);
    expect(focuses[focusIndex]).toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it.each([
    ["ArrowRight", true, false, 1],
    ["ArrowLeft", true, false, 1],
    ["ArrowRight", false, true, 0],
    ["ArrowLeft", false, true, 0],
    ["Home", false, true, 0],
    ["End", true, false, 1],
  ])("moves the sponge direction on %s from %s", (key, from, to, focusIndex) => {
    const onBrushSaturating = vi.fn();
    const [group] = findAllByRole(
      BrushRetouchControls(
        spongeProps({ brushSaturating: from, onBrushSaturating }),
      ),
      "radiogroup",
    );
    const { event, focuses } = press(group, key, { count: SPONGE_MODES.length });

    expect(onBrushSaturating).toHaveBeenCalledWith(to);
    expect(focuses[focusIndex]).toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("leaves other keys alone", () => {
    const onBrushTonalRange = vi.fn();
    const [group] = findAllByRole(
      BrushRetouchControls(tonalProps({ onBrushTonalRange })),
      "radiogroup",
    );
    const { event } = press(group, "Tab", { count: TONAL_RANGES.length });

    expect(onBrushTonalRange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
