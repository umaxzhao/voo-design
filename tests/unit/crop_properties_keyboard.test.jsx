// The crop mode and ratio preset pickers are radiogroups, so the APG radio
// pattern applies: one radio per group is a Tab stop (roving tabindex) and the
// arrow keys move selection and focus, wrapping at the ends. Before this test
// every radio was a Tab stop and no arrow key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
}));

import CropProperties, {
  handleRadioGroupKeyDown,
} from "../../src/canvas/components/editor_properties/crop_properties.jsx";

const MODES = ["free", "ratio", "size"];
const RATIOS = [1, 4 / 3, 3 / 2, 16 / 9, 9 / 16, 3 / 4, 4 / 5, 21 / 9];

const radioTags = (html) => html.match(/<button\b[^>]*role="radio"[^>]*>/g) ?? [];

function press(key, { values, active, onSelect }) {
  const focuses = values.map(() => vi.fn());
  const event = {
    key,
    preventDefault: vi.fn(),
    currentTarget: {
      querySelectorAll: () => focuses.map((focus) => ({ focus })),
    },
  };
  handleRadioGroupKeyDown(event, values, active, onSelect);
  return { event, focuses };
}

describe("crop properties radio groups", () => {
  it("keeps one Tab stop per group (roving tabindex)", () => {
    const html = renderToStaticMarkup(
      <CropProperties cropMode="ratio" cropRatio={4 / 3} />,
    );
    const tags = radioTags(html);
    const tabStops = tags.filter((tag) => /tabindex="0"/.test(tag));

    expect(tags).toHaveLength(MODES.length + RATIOS.length);
    expect(tabStops).toHaveLength(2);
    expect(
      tabStops.filter((tag) => /aria-checked="true"/.test(tag)),
    ).toHaveLength(2);
  });

  it("moves crop mode with the arrow keys and wraps at the ends", () => {
    const onSelect = vi.fn();
    const options = { values: MODES, active: "free", onSelect };

    const right = press("ArrowRight", options);
    expect(right.event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenLastCalledWith("ratio");
    expect(right.focuses[1]).toHaveBeenCalled();

    const left = press("ArrowLeft", options);
    expect(onSelect).toHaveBeenLastCalledWith("size");
    expect(left.focuses[2]).toHaveBeenCalled();
  });

  it("jumps to the ends with Home and End", () => {
    const onSelect = vi.fn();
    const options = { values: MODES, active: "ratio", onSelect };

    press("Home", options);
    expect(onSelect).toHaveBeenLastCalledWith("free");

    press("End", options);
    expect(onSelect).toHaveBeenLastCalledWith("size");
  });

  it("leaves other keys to the browser", () => {
    const onSelect = vi.fn();
    const { event } = press("a", { values: MODES, active: "free", onSelect });

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("moves the ratio preset with the arrow keys", () => {
    const onSelect = vi.fn();
    const options = { values: RATIOS, active: 1, onSelect };

    const right = press("ArrowRight", options);
    expect(right.event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenLastCalledWith(4 / 3);
    expect(right.focuses[1]).toHaveBeenCalled();

    const left = press("ArrowLeft", options);
    expect(onSelect).toHaveBeenLastCalledWith(21 / 9);
    expect(left.focuses[RATIOS.length - 1]).toHaveBeenCalled();
  });

  it("starts from an edge when no preset matches the current ratio", () => {
    const onSelect = vi.fn();
    const options = { values: RATIOS, active: 2.5, onSelect };

    const right = press("ArrowRight", options);
    expect(onSelect).toHaveBeenLastCalledWith(RATIOS[0]);

    press("ArrowLeft", options);
    expect(onSelect).toHaveBeenLastCalledWith(RATIOS[RATIOS.length - 1]);
  });
});
