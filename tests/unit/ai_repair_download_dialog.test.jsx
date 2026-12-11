import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AiRepairDownloadDialog from "../../src/canvas/components/ai_repair_download_dialog.jsx";

vi.mock("../../src/canvas/use_i18n.js", () => ({ useI18n: () => ({ t: key => key }) }));

describe("AiRepairDownloadDialog module", () => {
  it("exports the dialog component as its default export", () => {
    expect(typeof AiRepairDownloadDialog).toBe("function");
  });
  it.each(["downloading", "running"])("keeps Cancel available during %s", phase => {
    const html = renderToStaticMarkup(<AiRepairDownloadDialog state={{ phase }}
      onCancel={() => {}} onDownload={() => {}} />);
    expect(html).toContain("editor.cancel");
    expect(html).not.toContain('disabled=""');
  });

  it("renders a lightweight status toast instead of a download modal while running", () => {
    const html = renderToStaticMarkup(
      <AiRepairDownloadDialog
        state={{ phase: "running" }}
        onCancel={() => {}}
        onDownload={() => {}}
      />,
    );
    expect(html).toContain('data-testid="ai-repair-running-toast"');
    expect(html).toContain('role="status"');
    expect(html).toContain("editor.aiRepair.running");
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("editor.aiRepair.downloadTitle");
  });
});

it("offers a retry after a failed matting run", () => {
  const html = renderToStaticMarkup(
    <AiRepairDownloadDialog
      state={{ phase: "runFailed", kind: "matting", progress: 0 }}
      onCancel={() => {}}
      onDownload={() => {}}
    />,
  );
  expect(html).toContain('role="dialog"');
  expect(html).toContain("editor.matting.retry");
});
