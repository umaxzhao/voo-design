import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import StaleDocumentNotice from "../../src/canvas/components/agent-panel/stale_document_notice.jsx";
import zhExtended from "../../src/shared/i18n/extended-zh.js";

const t = (key) => zhExtended[key] ?? key;
const REQUIRED_COPY = "文档已被其他窗口修改，已重新读取，请重试";

describe("stale document notice", () => {
  it("shows the conflict copy and the refreshed revision", () => {
    const markup = renderToStaticMarkup(
      <StaleDocumentNotice
        notice={{ expectedRevision: "h_1", actualRevision: "h_2" }}
        onDismiss={() => {}}
        t={t}
      />,
    );
    expect(markup).toContain('data-testid="agent-stale-document-notice"');
    expect(markup).toContain(REQUIRED_COPY);
    expect(markup).toContain('data-revision="h_2"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-atomic="true"');
    expect(markup).toContain('aria-label="关闭"');
    expect(markup).not.toMatch(/tabindex|autofocus/i);
  });

  it("renders nothing when there is no conflict", () => {
    expect(renderToStaticMarkup(<StaleDocumentNotice t={t} />)).toBe("");
  });

  it("ships the required Chinese copy", () => {
    expect(zhExtended["agent.staleDocument.notice"]).toBe(REQUIRED_COPY);
  });
});
