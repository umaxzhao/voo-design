// Every control on a live-filter row must clear the 24px target contract and
// show a keyboard focus ring, while the status dot itself stays a small mark.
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

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;
const noop = () => {};

/** Finds the opening tag of the button carrying the given test id. */
function buttonTag(html, testId) {
  const tags = html.match(/<button\b[^>]*>/g) ?? [];
  return tags.find((tag) => tag.includes(`data-testid="${testId}"`));
}

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("live-filter row target sizes", () => {
  const object = {
    id: "img-1",
    kind: "image",
    width: 320,
    height: 240,
    adjustments: {
      liveFilters: [createLiveFilterEntry("blur"), createLiveFilterEntry("sepia")],
    },
  };
  const html = renderToStaticMarkup(
    <LiveFilterStack object={object} edit={noop} editAndCommit={noop} />,
  );

  const controls = [
    "live-filter-toggle-blur",
    "live-filter-move-up-blur",
    "live-filter-move-down-blur",
    "live-filter-mask-blur",
    "live-filter-remove-blur",
  ];

  it.each(controls)("%s is at least 24x24", (testId) => {
    const tag = buttonTag(html, testId);
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });

  it.each(controls)("%s draws a focus-visible ring", (testId) => {
    const tag = buttonTag(html, testId);
    expect(tag).toBeDefined();
    expect(tag).toContain("focus-visible:ring-1");
    expect(tag).not.toContain("focus-visible:outline-none focus-visible:ring-0");
  });

  // The title is the row's primary action: it opens the parameter editor.
  // A plain text line box is ~13px tall, so it was the last control in the
  // row still below the same 24px contract as the icon actions beside it.
  it("makes the row title a 24px-high target that keeps its ellipsis", () => {
    const tag = buttonTag(html, "live-filter-open-blur");
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    const inner =
      html.match(
        /<button[^>]*data-testid="live-filter-open-blur"[^>]*>([\s\S]*?)<\/button>/,
      )?.[1] ?? "";
    expect(inner).toMatch(/<span[^>]*class="[^"]*\btruncate\b/);
  });

  it("keeps the enable switch's status dot an 8px mark", () => {
    const toggle = buttonTag(html, "live-filter-toggle-blur");
    expect(toggle).not.toContain("size-2 ");
    expect(html).toMatch(/<span[^>]*class="[^"]*\bsize-2\b[^"]*rounded-full[^"]*"[^>]*><\/span>/);
  });
});
