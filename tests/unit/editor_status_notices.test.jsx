import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EditorStatusNotices from "../../src/canvas/components/editor_status_notices.jsx";

const base = { t: (key) => key, engine: {}, setPersistQuota: () => {}, setAiErrorText: () => {}, downloadMattingModel: () => {}, cancelMattingModelDownload: () => {} };

describe("EditorStatusNotices", () => {
  it("announces transient notices politely and errors assertively", () => {
    const html = renderToStaticMarkup(
      <EditorStatusNotices {...base} savedNotice="done" exportNotice="warn" applyError="true" persistQuota={{ source: "test" }} regionHint="hint" regionHintTone="error" imageActionPending />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('role="alert"');
  });

  it("offers a dismiss control for the notices that persist", () => {
    const html = renderToStaticMarkup(<EditorStatusNotices {...base} persistQuota={{ source: "test" }} aiErrorText="failed" />);
    expect(html).toContain("error.dismiss");
    expect(html.match(/<button/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("renders nothing when every notice is clear", () => {
    expect(renderToStaticMarkup(<EditorStatusNotices {...base} />)).toBe("");
  });
});
