// Polyfill window for the Node test environment.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}

import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { useUserStore } from "../../src/canvas/store/user_store.js";
import { openSignIn } from "../../src/canvas/components/agent-panel/sign_in.js";
import ProfileSection from "../../src/canvas/components/settings_profile.jsx";

beforeEach(() => {
  useUserStore.setState({ isAuthModalOpen: false, authModalMode: "login" });
});

afterEach(() => {
  useUserStore.setState({ isAuthModalOpen: false, authModalMode: "login" });
});

// Every guest hint that promises a sign-in ends in the same action. Opening
// the Settings tab alone leaves the form collapsed behind a second button, so
// the promised next step is not actually taken.
describe("the sign-in action behind a guest hint", () => {
  it("opens Settings and asks for the sign-in form", () => {
    const details = [];
    const listener = (event) => details.push(event.detail);
    window.addEventListener("voo:open-settings", listener);
    openSignIn();
    window.removeEventListener("voo:open-settings", listener);
    expect(details).toEqual([{ tab: "general" }]);
    expect(useUserStore.getState().isAuthModalOpen).toBe(true);
  });

  it("shows the form when the visitor asked for sign-in", () => {
    openSignIn();
    const html = renderToStaticMarkup(<ProfileSection />);
    expect(html).toContain('data-testid="profile-auth-form"');
  });

  it("keeps the form closed when Settings opens for another reason", () => {
    const html = renderToStaticMarkup(<ProfileSection />);
    expect(html).not.toContain('data-testid="profile-auth-form"');
  });

  it("opens the form in register mode when that is what was asked", () => {
    openSignIn("register");
    const html = renderToStaticMarkup(<ProfileSection />);
    expect(html).toContain('data-testid="profile-auth-form"');
    expect(html).toContain('data-testid="profile-auth-register"');
  });
});
