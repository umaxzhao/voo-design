// The stack's reorder actions must reflect where the entry sits: the first
// row cannot move up and the last cannot move down. Without the disabled
// state those controls are silent no-ops that also stay in the tab order.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}
if (typeof globalThis.Element === "undefined") {
  globalThis.Element = class Element {};
}

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

import LiveFilterStack from "../../src/canvas/components/editor_properties/live_filter_stack.jsx";
import { createLiveFilterEntry } from "../../src/canvas/editor/live_filter_stack.js";

const noop = () => {};

/** Finds the opening tag of the button carrying the given test id. */
function buttonTag(html, testId) {
  const tags = html.match(/<button\b[^>]*>/g) ?? [];
  return tags.find((tag) => tag.includes(`data-testid="${testId}"`));
}

/** True only for the disabled attribute, not the `disabled:` class variants. */
function isDisabled(tag) {
  return /\sdisabled(?:=""|\s|>)/.test(tag);
}

function renderStack(kinds) {
  const object = {
    id: "img-1",
    kind: "image",
    width: 320,
    height: 240,
    adjustments: { liveFilters: kinds.map((kind) => createLiveFilterEntry(kind)) },
  };
  return renderToStaticMarkup(
    <LiveFilterStack object={object} edit={noop} editAndCommit={noop} />,
  );
}

describe("live-filter reorder bounds", () => {
  it("disables moving up on the first entry and moving down on the last", () => {
    const html = renderStack(["blur", "sepia", "highPass"]);

    expect(isDisabled(buttonTag(html, "live-filter-move-up-blur"))).toBe(true);
    expect(isDisabled(buttonTag(html, "live-filter-move-down-blur"))).toBe(false);

    expect(isDisabled(buttonTag(html, "live-filter-move-up-sepia"))).toBe(false);
    expect(isDisabled(buttonTag(html, "live-filter-move-down-sepia"))).toBe(false);

    expect(isDisabled(buttonTag(html, "live-filter-move-up-highPass"))).toBe(false);
    expect(isDisabled(buttonTag(html, "live-filter-move-down-highPass"))).toBe(true);
  });

  it("disables both directions for a single-entry stack", () => {
    const html = renderStack(["blur"]);

    expect(isDisabled(buttonTag(html, "live-filter-move-up-blur"))).toBe(true);
    expect(isDisabled(buttonTag(html, "live-filter-move-down-blur"))).toBe(true);
  });
});
