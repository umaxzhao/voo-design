import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LiveAnnouncer, orderLiveMessages } from "../../src/canvas/components/live_announcer.jsx";
import EditorStatusNotices from "../../src/canvas/components/editor_status_notices.jsx";

describe("live message ordering", () => {
  it("keeps first-appearance order, dedupes text and drops gone messages", () => {
    expect(
      orderLiveMessages([], [
        { text: "Saved", politeness: "polite" },
        { text: "Export failed", politeness: "assertive" },
        { text: "Saved", politeness: "assertive" },
      ]),
    ).toEqual([
      { text: "Saved", politeness: "polite" },
      { text: "Export failed", politeness: "assertive" },
    ]);

    // A new message appends; a surviving one keeps its earlier slot.
    expect(
      orderLiveMessages(["Export failed", "Saved"], [
        { text: "Saved", politeness: "polite" },
        { text: "Quota", politeness: "assertive" },
      ]),
    ).toEqual([
      { text: "Saved", politeness: "polite" },
      { text: "Quota", politeness: "assertive" },
    ]);
    expect(orderLiveMessages(["Saved"], [])).toEqual([]);
  });

  it("splits politeness into two regions with the ordered text", () => {
    const html = renderToStaticMarkup(
      <LiveAnnouncer
        messages={[
          { text: "Saved", politeness: "polite" },
          { text: "Failed", politeness: "assertive" },
          { text: "Exported", politeness: "polite" },
        ]}
      />,
    );
    expect(html).toContain('data-testid="live-announcer-polite"');
    expect(html).toMatch(/live-announcer-polite[^>]*>Saved\. Exported</);
    expect(html).toMatch(/live-announcer-assertive[^>]*>Failed</);
  });
});

describe("EditorStatusNotices announcements", () => {
  it("routes ordered, deduped text through one live channel and silences the visual toasts", () => {
    const html = renderToStaticMarkup(
      <EditorStatusNotices
        savedNotice="Saved draft"
        exportNotice="Shared error"
        applyError="Apply broke"
        imageActionError="Image broke"
        splitLayersError="Split broke"
        regionHint="Shared error"
        t={(key) => key}
        setPersistQuota={vi.fn()}
        setAiErrorText={vi.fn()}
        downloadMattingModel={vi.fn()}
        cancelMattingModelDownload={vi.fn()}
      />,
    );
    // First appearance order inside each politeness region, duplicate dropped.
    expect(html).toMatch(/live-announcer-assertive[^>]*>Apply broke\. Image broke\. editor\.taskbar\.splitError</);
    const polite = /data-testid="live-announcer-polite">([^<]*)</.exec(html)?.[1] ?? "";
    expect(polite).toBe("Saved draft editor.saved. Shared error");
    expect(polite.match(/Shared error/g)?.length).toBe(1);
    // The visible toast keeps its dismiss controls but is no longer a live region.
    expect(html).toContain('aria-live="off"');
  });
});
