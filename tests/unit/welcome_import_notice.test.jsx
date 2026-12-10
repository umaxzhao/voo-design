import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeImportNotice } from "../../src/canvas/components/welcome_dashboard/welcome_import_notice.jsx";

const t = (key) => key;

describe("WelcomeImportNotice", () => {
  it("shows import skips on the welcome page without an editor", () => {
    const html = renderToStaticMarkup(
      <WelcomeImportNotice t={t} notice={{ reasons: ["use-external-href", "use-missing-target"], extra: 3 }} />,
    );
    expect(html).toContain('data-testid="welcome-import-notice"');
    expect(html).toContain("<details");
    expect(html).toContain("editor.importWarningReason.use-external-href");
    expect(html).toContain("editor.importWarningReason.use-missing-target");
    expect(html).toContain("editor.importWarningMore");
  });

  it("stays empty without warnings", () => {
    expect(renderToStaticMarkup(<WelcomeImportNotice t={t} notice={null} />)).toBe("");
  });
});
