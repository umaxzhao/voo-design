import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeRenameModal } from "../../src/canvas/components/welcome_dashboard/welcome_dialogs_and_shortcuts.jsx";

const t = (key) => key;

describe("WelcomeRenameModal", () => {
  it("names the dialog and marks the input required", () => {
    const html = renderToStaticMarkup(
      <WelcomeRenameModal t={t} renameItem={{ id: "f1" }} setRenameItem={vi.fn()} renameInput="poster" setRenameInput={vi.fn()} handleConfirmRename={vi.fn()} />,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toMatch(/<input[^>]*aria-label="welcome\.dialog\.renamePlaceholder"/);
    expect(html).toMatch(/<input[^>]*aria-required="true"/);
  });

  it("renders nothing without an item", () => {
    expect(renderToStaticMarkup(<WelcomeRenameModal t={t} renameItem={null} setRenameItem={vi.fn()} renameInput="" setRenameInput={vi.fn()} handleConfirmRename={vi.fn()} />)).toBe("");
  });
});
