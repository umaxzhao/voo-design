import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeImportNotice } from "../../src/canvas/components/welcome_dashboard/welcome_import_notice.jsx";

const t = (key) => key;

describe("WelcomeImportNotice", () => {
  it("shows import skips on the welcome page without an editor", () => {
    const html = renderToStaticMarkup(
      <WelcomeImportNotice t={t} notice={{ items: [{ reason: "use-external-href", fileName: "a.svg" }, { reason: "use-missing-target", fileName: "b.svg" }] }} />,
    );
    expect(html).toContain('data-testid="welcome-import-notice"');
    expect(html).toContain("<details");
    expect(html).toContain("editor.importWarningReason.use-external-href");
    expect(html).toContain("editor.importWarningReason.use-missing-target");
    expect(html).toContain("a.svg");
    expect(html).toContain("b.svg");
  });

  it("folds everything past the first ten into a collapsible list", () => {
    const items = Array.from({ length: 12 }, (_, index) => ({ reason: `reason-${index}`, fileName: `f-${index}.svg` }));
    const html = renderToStaticMarkup(<WelcomeImportNotice t={t} notice={{ items }} />);
    const more = html.indexOf("editor.importWarningMore");
    expect(html.indexOf("editor.importWarningReason.reason-9")).toBeLessThan(more);
    expect(html.indexOf("editor.importWarningReason.reason-10")).toBeGreaterThan(more);
    expect(html).toContain("f-11.svg");
  });

  it("stays empty without warnings", () => {
    expect(renderToStaticMarkup(<WelcomeImportNotice t={t} notice={null} />)).toBe("");
  });
});
