// Settings accessibility regressions. Unit tests render the real settings
// shell/server-side and assert the same structural rules axe reported.
if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();
if (typeof globalThis.document === "undefined") globalThis.document = { body: {} };
if (typeof globalThis.Element === "undefined") globalThis.Element = class Element {};

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("react-dom", async (original) => ({
  ...(await original()),
  createPortal: (node) => node,
}));

import SettingsDrawer from "../../src/canvas/components/settings_drawer.jsx";

const render = (tab) =>
  renderToStaticMarkup(<SettingsDrawer open initialTab={tab} onClose={() => {}} />);

describe("settings accessibility", () => {
  it("does not put the tabpanel role on a main element", () => {
    const html = render("general");
    expect(html).toContain('role="tabpanel"');
    expect(html).not.toMatch(/<main[^>]*role="tabpanel"/);
  });

  it("includes the avatar's visible initials in its accessible name", () => {
    const html = render("general");
    const button = html.match(/<button[^>]*data-testid="profile-avatar"[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(button).not.toBe("");
    const aria = /aria-label="([^"]*)"/.exec(button)?.[1] ?? "";
    const visible = button.replace(/<[^>]+>/g, "").trim();
    expect(visible).not.toBe("");
    expect(aria).toContain(visible);
  });
});
