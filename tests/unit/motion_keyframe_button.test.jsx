import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MotionKeyframeButton from "../../src/canvas/components/editor_properties/motion_keyframe_button.jsx";
import ScrubField from "../../src/canvas/components/scrub_field.jsx";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
}));

const engineFor = (node) => ({
  getDocument: () => ({ nodes: [node], timeline: { duration: 5, fps: 30 } }),
  setDoc: vi.fn(),
});

describe("motion keyframe diamond", () => {
  it("renders for a selected object and reflects a frame at the playhead", () => {
    const quiet = { id: "n", x: 10, animations: [] };
    expect(
      renderToStaticMarkup(
        <MotionKeyframeButton motionKey={{ engine: engineFor(quiet), node: quiet }} property="x" />,
      ),
    ).toContain('data-testid="motion-key-x"');

    const keyed = {
      id: "n",
      x: 10,
      animations: [{ property: "x", keyframes: [{ time: 0, value: 10, easing: "linear" }] }],
    };
    const html = renderToStaticMarkup(
      <MotionKeyframeButton motionKey={{ engine: engineFor(keyed), node: keyed }} property="x" />,
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("fill=\"currentColor\"");
  });

  it("lets a scrub field carry the diamond as a trailing control", () => {
    const html = renderToStaticMarkup(
      <ScrubField
        prefix="X"
        value={12}
        min={-100}
        max={100}
        ariaLabel="X"
        onValueChange={() => {}}
        trailing={<span data-testid="trailing-key" />}
      />,
    );
    expect(html).toContain('data-testid="trailing-key"');
  });
});

// The diamond is an icon-only control in a dense inspector row: its hit area
// must still clear the 24px target contract and show a keyboard focus ring.
describe("motion keyframe target", () => {
  const node = { id: "n", x: 10, animations: [] };
  const html = renderToStaticMarkup(
    <MotionKeyframeButton motionKey={{ engine: engineFor(node), node }} property="x" />,
  );
  const tag = html.match(/<button\b[^>]*>/)?.[0] ?? "";

  it("is at least 24x24", () => {
    expect(tag).toContain("h-6");
    expect(tag).toContain("w-6");
  });

  it("shows a focus-visible ring", () => {
    expect(tag).toContain("focus-visible:ring-1");
  });
});
