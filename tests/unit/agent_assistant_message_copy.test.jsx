import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AssistantMessageCopy, { copyStatusText } from "../../src/canvas/components/agent-panel/assistant_message_copy.jsx";
import zh from "../../src/shared/i18n/zh.js";

const t = (key) => zh[key] ?? key;

describe("assistant message copy action", () => {
  it("renders a labelled, keyboard-focusable button and a polite live region", () => {
    const markup = renderToStaticMarkup(<AssistantMessageCopy content="hello" t={t} />);
    expect(markup).toContain('data-testid="assistant-message-copy"');
    expect(markup).toContain('<button');
    expect(markup).toContain('aria-label="复制回复"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-atomic="true"');
    expect(markup).toContain('data-status="idle"');
  });

  it("offers a labelled retry action only when a retry handler is provided", () => {
    const withRetry = renderToStaticMarkup(<AssistantMessageCopy content="hello" t={t} onRetry={() => {}} />);
    expect(withRetry).toContain('data-testid="assistant-message-retry"');
    expect(withRetry).toContain('aria-label="重新生成回复"');
    const withoutRetry = renderToStaticMarkup(<AssistantMessageCopy content="hello" t={t} />);
    expect(withoutRetry).not.toContain('data-testid="assistant-message-retry"');
  });

  it("announces copied and failed states politely", () => {
    expect(copyStatusText("idle", t)).toBe("");
    expect(copyStatusText("copied", t)).toBe("已复制");
    expect(copyStatusText("failed", t)).toBe("复制失败");
  });
});
