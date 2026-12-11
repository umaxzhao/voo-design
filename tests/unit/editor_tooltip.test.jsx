import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EditorTooltip from "../../src/canvas/components/editor_tooltip.jsx";

describe("EditorTooltip", () => {
  it("describes the trigger so a focused button reads its shortcut", () => {
    const html = renderToStaticMarkup(
      <EditorTooltip title="Bold" shortcut="⌘B">
        <button type="button" aria-label="Bold">B</button>
      </EditorTooltip>,
    );
    expect(html).toContain("aria-describedby");
    expect(html).toContain("Bold");
  });

  it("keeps the description wired even without a shortcut", () => {
    const html = renderToStaticMarkup(
      <EditorTooltip title="Bold">
        <button type="button" aria-label="Bold">B</button>
      </EditorTooltip>,
    );
    expect(html).toContain("aria-describedby");
  });
});
