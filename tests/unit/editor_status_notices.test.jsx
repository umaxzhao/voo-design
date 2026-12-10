import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EditorStatusNotices from "../../src/canvas/components/editor_status_notices.jsx";

const t = (key) => key;
const base = { t, setPersistQuota: () => {}, setAiErrorText: () => {},
  downloadMattingModel: () => {}, cancelMattingModelDownload: () => {} };

describe("EditorStatusNotices import warnings", () => {
  it("shows a notice for skipped import content", () => {
    const html = renderToStaticMarkup(
      <EditorStatusNotices {...base} importNotice={["use-external-href"]} />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("editor.importWarning");
  });

  it("renders nothing when there is no notice", () => {
    const html = renderToStaticMarkup(<EditorStatusNotices {...base} />);
    expect(html).not.toContain("editor.importWarning");
  });
});
