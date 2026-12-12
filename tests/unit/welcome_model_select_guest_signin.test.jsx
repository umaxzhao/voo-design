// Polyfill the browser globals this component's imports touch in Node.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}

import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import WelcomeModelSelect from "../../src/canvas/components/welcome_dashboard/welcome_model_select.jsx";
import { useUserStore } from "../../src/canvas/store/user_store.js";
import { t } from "../../src/shared/i18n.js";

const groups = [
  {
    cliId: "credits",
    name: "VOO Cloud",
    models: [{ id: "credits::voo-trial", label: "Test Model" }],
  },
];

const render = (overrides = {}) =>
  renderToStaticMarkup(
    <WelcomeModelSelect
      label="Model"
      modelGroups={groups}
      selectedModel="credits::voo-trial"
      onSelectModel={() => {}}
      {...overrides}
    />,
  );

// A paid VOO Cloud model can stay selected after signing out. The welcome
// picker then has no matching option and shows only its placeholder, with no
// hint that the model needs an account: the agent panel already offers that
// next step, the welcome composer does not.
describe("the welcome model picker for a signed-out visitor", () => {
  beforeEach(() =>
    useUserStore.setState({ user: { isLoggedIn: false }, creditsBalance: null }),
  );

  it("offers sign-in when the selected VOO Cloud model needs an account", () => {
    const html = render({ selectedModel: "credits::voo-neon" });
    expect(html).toContain('data-testid="welcome-model-signin"');
  });

  it("keeps the sign-in action off for a signed-in user", () => {
    useUserStore.setState({ user: { isLoggedIn: true } });
    const html = render({ selectedModel: "credits::voo-neon" });
    expect(html).not.toContain('data-testid="welcome-model-signin"');
  });

  it("does not ask for sign-in while the guest can use the free trial", () => {
    const html = render({ selectedModel: "credits::voo-trial" });
    expect(html).not.toContain('data-testid="welcome-model-signin"');
  });

  // The trial is the only VOO Cloud route a guest can run, and the welcome
  // screen has no balance line: with the trial spent, the picker still showed
  // the free model as if nothing were wrong, and the guest only learned
  // otherwise from a failed submit. The agent panel already says it up front.
  it("offers sign-in once the free trial is used up", () => {
    useUserStore.setState({ creditsBalance: 0 });
    const html = render({ selectedModel: "credits::voo-trial" });
    expect(html).toContain('data-testid="welcome-model-signin"');
    expect(html).toContain(t("agent.guestHint.credits"));
  });

  it("keeps the spent-trial sign-in action off another provider's same-named model", () => {
    useUserStore.setState({ creditsBalance: 0 });
    const selectedModel = "custom::voo-trial";
    const html = render({
      selectedModel,
      modelGroups: [
        ...groups,
        { cliId: "custom", name: "Custom", models: [{ id: selectedModel, label: "Custom trial" }] },
      ],
    });
    expect(html).not.toContain('data-testid="welcome-model-signin"');
  });

  it("stays quiet while the trial still has credits", () => {
    useUserStore.setState({ creditsBalance: 5 });
    const html = render({ selectedModel: "credits::voo-trial" });
    expect(html).not.toContain('data-testid="welcome-model-signin"');
  });

  it("does not call a signed-in balance a spent trial", () => {
    useUserStore.setState({ user: { isLoggedIn: true }, creditsBalance: 0 });
    const html = render({ selectedModel: "credits::voo-trial" });
    expect(html).not.toContain('data-testid="welcome-model-signin"');
  });
});

// The agent panel shows the remaining trial credits, but the welcome screen
// only reacted once they were gone: a guest choosing a model here had no idea
// how much free trial was left before the first submit.
describe("the free trial credits on the welcome picker", () => {
  beforeEach(() =>
    useUserStore.setState({ user: { isLoggedIn: false }, creditsBalance: null }),
  );

  it("shows how much trial is left for a signed-out visitor", () => {
    useUserStore.setState({ creditsBalance: 5 });
    const html = render({ selectedModel: "credits::voo-trial" });
    expect(html).toContain('data-testid="welcome-model-credits"');
    expect(html).toContain(t("welcome.prompt.trialCredits", { count: 5 }));
  });

  it("keeps the account balance off the welcome picker for a signed-in user", () => {
    useUserStore.setState({ user: { isLoggedIn: true }, creditsBalance: 5 });
    const html = render({ selectedModel: "credits::voo-trial" });
    expect(html).not.toContain('data-testid="welcome-model-credits"');
  });
});
