import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AgentModelMenu from "../../src/canvas/components/agent-panel/agent_model_menu.jsx";

const groups = [
  {
    cliId: "credits",
    name: "VOO Cloud",
    models: [{ id: "credits::voo-trial", label: "Test Model" }],
  },
];

const render = (extra = {}) =>
  renderToStaticMarkup(
    <AgentModelMenu
      currentModel="credits::voo-trial"
      groups={groups}
      onSelect={() => {}}
      onClose={() => {}}
      triggerRef={{ current: null }}
      composerRef={{ current: null }}
      {...extra}
    />,
  );

// A guest only sees the free trial model under VOO Cloud: the paid models are
// not listed until there is an account. Without a sign-in entry here the
// picker is a dead end, and the guest cannot learn why the list is short.
describe("the model picker for a signed-out visitor", () => {
  it("offers a sign-in entry to unlock the other VOO Cloud models", () => {
    const html = render({ signedIn: false });
    expect(html).toContain('data-testid="agent-model-menu-signin"');
  });

  it("keeps the entry off for a signed-in user", () => {
    const html = render({ signedIn: true });
    expect(html).not.toContain('data-testid="agent-model-menu-signin"');
  });

  it("still lists the free trial model for a guest", () => {
    const html = render({ signedIn: false });
    expect(html).toContain('data-testid="model-option-credits::voo-trial"');
  });
});
