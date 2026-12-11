import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EmptyState from "../../src/canvas/components/ui/empty_state.jsx";

describe("EmptyState", () => {
  it("renders the message and the action", () => {
    const html = renderToStaticMarkup(
      <EmptyState message="No layers yet" action={<button type="button">Create</button>} testId="empty" />,
    );
    expect(html).toContain('data-testid="empty"');
    expect(html).toContain("No layers yet");
    expect(html).toContain("<button");
  });

  it("keeps the 11px message legible: neutral-400, not neutral-500", () => {
    const html = renderToStaticMarkup(<EmptyState message="Nothing here" />);
    expect(html).toContain("text-neutral-400");
    expect(html).not.toContain("text-neutral-500");
  });
});
