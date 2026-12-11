import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeOpenNotice, cleanReason } from "../../src/canvas/components/welcome_dashboard/welcome_open_notice.jsx";

const t = (key) => key;

describe("WelcomeOpenNotice", () => {
  it("renders nothing without a notice", () => {
    expect(renderToStaticMarkup(<WelcomeOpenNotice t={t} notice={null} />)).toBe("");
  });

  it("announces the error and offers a keyboard dismiss", () => {
    const html = renderToStaticMarkup(<WelcomeOpenNotice t={t} notice={{ key: "welcome.recent.openFailed", reason: "bad json" }} onDismiss={vi.fn()} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("welcome.recent.openFailed");
    expect(html).toContain('aria-label="welcome.notice.dismiss"');
    expect(html).toContain("<button");
  });

  it("keeps only the first line of a technical reason", () => {
    expect(cleanReason("Unexpected token\n  at JSON.parse\n  at open")).toBe("Unexpected token");
    expect(cleanReason("x".repeat(300))).toHaveLength(160);
    expect(cleanReason(undefined)).toBe("");
  });

  it("omits the dismiss button when no handler is given", () => {
    const html = renderToStaticMarkup(<WelcomeOpenNotice t={t} notice={{ key: "welcome.recent.openFailed", reason: "x" }} />);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("<button");
  });
});
