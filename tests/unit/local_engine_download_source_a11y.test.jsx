// The local-engine download-source picker (Hugging Face Hub / HF-Mirror) is a
// radiogroup, so the APG radio pattern applies: one radio owns the Tab stop
// (roving tabindex), arrows move selection and focus with wrapping, and
// Home/End jump to the ends. Before this test both radios were Tab stops and
// no key was handled on the group.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import SettingsLocalEngine, {
  handleDownloadSourceKeyDown,
} from "../../src/canvas/components/settings_local_engine.jsx";
import {
  VOO_HF_HUB_ORIGIN,
  VOO_HF_MIRROR_ORIGIN,
} from "../../src/shared/local_engine_contract.js";

const sourceTags = (html) =>
  (html.match(/<button\b[^>]*role="radio"[^>]*>/g) ?? []).filter(
    (tag) => tag.includes("local-engine-hf-hub") || tag.includes("local-engine-hf-mirror"),
  );

const keyEvent = (key, focuses = []) => ({
  key,
  preventDefault: vi.fn(),
  currentTarget: {
    querySelectorAll: () => focuses.map((focus) => ({ focus })),
  },
});

describe("local engine download-source radio group", () => {
  it("keeps a single tab stop on the checked radio", () => {
    const html = renderToStaticMarkup(<SettingsLocalEngine />);
    const tags = sourceTags(html);
    expect(tags).toHaveLength(2);

    const checked = tags.filter((tag) => tag.includes('aria-checked="true"'));
    expect(checked).toHaveLength(1);
    expect(checked[0]).toContain('tabindex="0"');

    const unchecked = tags.filter((tag) => tag.includes('aria-checked="false"'));
    for (const tag of unchecked) expect(tag).toContain('tabindex="-1"');
  });

  it("moves to the other source with an arrow key and focuses it", () => {
    const onSelect = vi.fn();
    const focuses = [vi.fn(), vi.fn()];

    const event = keyEvent("ArrowRight", focuses);
    handleDownloadSourceKeyDown(event, VOO_HF_HUB_ORIGIN, onSelect);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(VOO_HF_MIRROR_ORIGIN);
    expect(focuses[1]).toHaveBeenCalled();

    // Wrapping from the last source goes back to the first.
    const wrap = keyEvent("ArrowRight", focuses);
    handleDownloadSourceKeyDown(wrap, VOO_HF_MIRROR_ORIGIN, onSelect);
    expect(onSelect).toHaveBeenLastCalledWith(VOO_HF_HUB_ORIGIN);
    expect(focuses[0]).toHaveBeenCalled();
  });

  it("jumps to the ends with Home and End and leaves other keys alone", () => {
    const onSelect = vi.fn();
    const focuses = [vi.fn(), vi.fn()];

    const home = keyEvent("Home", focuses);
    handleDownloadSourceKeyDown(home, VOO_HF_MIRROR_ORIGIN, onSelect);
    expect(home.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenLastCalledWith(VOO_HF_HUB_ORIGIN);

    const end = keyEvent("End", focuses);
    handleDownloadSourceKeyDown(end, VOO_HF_HUB_ORIGIN, onSelect);
    expect(end.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenLastCalledWith(VOO_HF_MIRROR_ORIGIN);

    const enter = keyEvent("Enter", focuses);
    handleDownloadSourceKeyDown(enter, VOO_HF_HUB_ORIGIN, onSelect);
    expect(enter.preventDefault).not.toHaveBeenCalled();
  });
});
