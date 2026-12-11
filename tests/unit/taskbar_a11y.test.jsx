// Bottom AI toolbar / More menu accessibility regressions.
if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();
if (typeof globalThis.document === "undefined") globalThis.document = { body: {} };
if (typeof globalThis.Element === "undefined") globalThis.Element = class Element {};

const harness = vi.hoisted(() => ({ open: true, calls: 0, tracking: false }));
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("react", async (original) => {
  const actual = await original();
  return {
    ...actual,
    useState: (initial) => {
      if (!harness.tracking) return actual.useState(initial);
      harness.calls += 1;
      const result = actual.useState(initial);
      return harness.calls === 1 && harness.open ? [true, result[1]] : result;
    },
  };
});
vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

import { EditorZoom } from "../../src/canvas/components/editor_zoom.jsx";

const renderMenu = () => {
  harness.tracking = true;
  harness.calls = 0;
  try {
    return renderToStaticMarkup(
      <EditorZoom
        zoom={0.5}
        onZoomIn={() => {}}
        onZoomOut={() => {}}
        onFit={() => {}}
        canUndo
        canRedo
        grid={{ enabled: true }}
        showRulers={false}
        rulersAvailable={false}
        showGuides={false}
      />,
    );
  } finally {
    harness.tracking = false;
  }
};

describe("bottom toolbar More menu accessibility", () => {
  it("does not put aria-pressed on a menuitemcheckbox", () => {
    const html = renderMenu();
    const checkboxes = html.match(/<button[^>]*role="menuitemcheckbox"[^>]*>/g) ?? [];
    expect(checkboxes.length).toBeGreaterThan(0);
    for (const checkbox of checkboxes) expect(checkbox).not.toContain("aria-pressed");
  });

  it("lets the zoom-to-fit row's visible text name it", () => {
    const html = renderMenu();
    const fit = /<button[^>]*data-testid="editor-fit-btn"[^>]*>/.exec(html)?.[0] ?? "";
    expect(fit).not.toBe("");
    expect(fit).not.toMatch(/aria-label=/);
  });
});
