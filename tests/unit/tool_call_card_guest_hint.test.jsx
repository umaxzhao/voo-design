// Polyfill window for the Node test environment.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}

import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ToolCallCard from "../../src/canvas/components/tool_call_card.jsx";
import { useUserStore } from "../../src/canvas/store/user_store.js";

const render = (call) => renderToStaticMarkup(<ToolCallCard call={call} />);

// A failed tool call keeps the run going, so its card can be the only place a
// guest reads what went wrong: a hint that ends in "sign in" with no action is
// a dead end there, exactly as it was in the run banner.
describe("the guest hint on a failed tool call", () => {
  beforeEach(() => useUserStore.setState({ user: { isLoggedIn: false } }));

  it("carries the sign-in action with the sign-in hint", () => {
    const html = render({ name: "generate_image", status: "failed", error: "loginRequired" });
    expect(html).toContain("agent.guestHint.signIn");
    expect(html).toContain('data-testid="tool-call-signin-btn"');
  });

  it("carries it with the credits hint too", () => {
    const html = render({ name: "generate_image", status: "failed", error: "insufficientCredits" });
    expect(html).toContain("agent.guestHint.credits");
    expect(html).toContain('data-testid="tool-call-signin-btn"');
  });

  it("carries it when the unavailable hint says sign in for another route", () => {
    // The copy of agent.guestHint.unavailable promises sign-in as a way out;
    // a card showing it with no action would leave the guest at a dead end.
    const html = render({ name: "create_frame", status: "failed", error: "providerServerBusy" });
    expect(html).toContain("agent.guestHint.unavailable");
    expect(html).toContain('data-testid="tool-call-signin-btn"');
  });

  it("carries the Settings action with the model hint", () => {
    // "This model is not available. Pick another one in Settings." names a
    // next step the card did not offer: only account hints got a button.
    const html = render({ name: "generate_image", status: "failed", error: "providerModelNotFound" });
    expect(html).toContain("agent.guestHint.model");
    expect(html).toContain('data-testid="tool-call-model-settings-btn"');
  });

  it("carries it with the setup hint", () => {
    const html = render({ name: "create_frame", status: "failed", error: "providerKeyRequired" });
    expect(html).toContain("agent.guestHint.setup");
    expect(html).toContain('data-testid="tool-call-model-settings-btn"');
  });

  it("keeps the Settings action off a retry hint", () => {
    const html = render({ name: "generate_image", status: "failed", error: "networkInterrupted" });
    expect(html).toContain("agent.guestHint.network");
    expect(html).not.toContain('data-testid="tool-call-model-settings-btn"');
  });

  it("keeps the action off a hint that is not about an account", () => {
    const html = render({ name: "generate_image", status: "failed", error: "networkInterrupted" });
    expect(html).toContain("agent.guestHint.network");
    expect(html).not.toContain('data-testid="tool-call-signin-btn"');
  });

  it("keeps it off for a signed-in user", () => {
    useUserStore.setState({ user: { isLoggedIn: true } });
    const html = render({ name: "generate_image", status: "failed", error: "loginRequired" });
    expect(html).not.toContain('data-testid="tool-call-guest-hint"');
    expect(html).not.toContain('data-testid="tool-call-signin-btn"');
  });
});
