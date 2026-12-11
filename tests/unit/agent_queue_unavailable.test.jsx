// Polyfill window for the Node test environment.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The mocked unavailable queue: the local engine's /queue endpoint is down.
vi.mock("../../src/canvas/components/agent-panel/use_gpu_queue.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useGpuQueue: () => ({ known: false, running: null, queued: [], memory: null }) };
});

import AgentPanelView from "../../src/canvas/components/agent-panel/agent_panel_view.jsx";

const dict = {
  "agent.queue.unavailableError":
    "The local model queue is unreachable, so this run cannot continue. Retry after starting the engine, or cancel it.",
  "agent.panel.retry": "Retry last prompt",
  "agent.plan.review.cancel": "Cancel",
};
const t = (key) => dict[key] ?? key;

function render(extra = {}) {
  return renderToStaticMarkup(
    <AgentPanelView
      t={t}
      busy
      isEmpty={false}
      transcript={[]}
      directions={[]}
      directionChoice={{ current: null }}
      sessions={[]}
      activeId="s1"
      modelGroups={[]}
      currentModel="claude:claude-opus-5-5"
      reasoningEfforts={[]}
      reasoningEffort={null}
      onSelectReasoningEffort={() => {}}
      input=""
      setInput={() => {}}
      onSubmit={() => {}}
      onKeyDown={() => {}}
      turnRef={{ current: null }}
      send={() => {}}
      lastRequest={{ text: "draw" }}
      error={null}
      cancelled={false}
      candidates={[]}
      keepCandidate={() => {}}
      pipelineProgress={null}
      streamingText=""
      activeContext={null}
      setActiveContext={() => {}}
      activeTitle="Session"
      botMenuOpen={false}
      setBotMenuOpen={() => {}}
      handleSelectBot={() => {}}
      historyOpen={false}
      setHistoryOpen={() => {}}
      setModelMenuOpen={() => {}}
      startNewSession={() => {}}
      onClose={() => {}}
      modelMenuOpen={false}
      handleSelectModel={() => {}}
      openSession={() => {}}
      removeSession={() => {}}
      renamingSessionId={null}
      renameDraft=""
      setRenameDraft={() => {}}
      setRenamingSessionId={() => {}}
      renameSession={() => {}}
      configError={false}
      creditsError={false}
      onRetryStuck={() => {}}
      {...extra}
    />,
  );
}

describe("queue unavailable notice", () => {
  it("shows a readable error with Retry and Cancel instead of a silent stuck run", () => {
    const html = render();
    expect(html).toContain('data-testid="agent-queue-unavailable"');
    expect(html).toContain("unreachable");
    expect(html).toContain('data-testid="agent-queue-retry"');
    expect(html).toContain('data-testid="agent-queue-cancel"');
  });

  it("does not show the notice when no run is active", () => {
    const html = render({ busy: false });
    expect(html).not.toContain('data-testid="agent-queue-unavailable"');
  });
});

describe("credits notice for a signed-out visitor", () => {
  it("asks to sign in instead of offering a recharge they cannot use", () => {
    const html = render({ creditsError: true, error: "Out of VOO credits", signedIn: false });
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
    expect(html).not.toContain('data-testid="agent-credits-recharge-btn"');
  });

  it("keeps the recharge entry for a signed-in user", () => {
    const html = render({ creditsError: true, error: "Out of VOO credits", signedIn: true });
    expect(html).toContain('data-testid="agent-credits-recharge-btn"');
    expect(html).not.toContain('data-testid="agent-credits-signin-btn"');
  });
});

describe("free trial quota and guest error hints", () => {
  it("shows the remaining credits for the free trial model", () => {
    const html = render({ shownModelId: "credits::voo-trial", creditsBalance: 42 });
    expect(html).toContain('data-testid="agent-credits-balance"');
    expect(html).toContain("agent.creditsRemaining");
  });

  it("hides the balance for a paid model", () => {
    const html = render({ shownModelId: "claude:claude-opus-5-5", creditsBalance: 42 });
    expect(html).not.toContain('data-testid="agent-credits-balance"');
  });

  it.each([
    ["networkInterrupted", "agent.guestHint.network"],
    ["tooManyRequests", "agent.guestHint.busy"],
    ["providerServerBusy", "agent.guestHint.unavailable"],
  ])("explains %s to a signed-out visitor", (errorCode, key) => {
    const html = render({ error: "Something failed", errorCode, signedIn: false });
    expect(html).toContain(key);
  });

  it("does not repeat the hint for a signed-in user", () => {
    const html = render({ error: "Something failed", errorCode: "networkInterrupted", signedIn: true });
    expect(html).not.toContain("agent.guestHint.network");
  });
});

describe("guest hints for the wider error set", () => {
  it.each([
    ["streamInterrupted", "agent.guestHint.retry"],
    ["agentStreamStalled", "agent.guestHint.retry"],
    ["agentContextOverflow", "agent.guestHint.context"],
    ["agentStepLimit", "agent.guestHint.steps"],
    ["agentNoCanvasContent", "agent.guestHint.retry"],
    ["providerModelNotFound", "agent.guestHint.model"],
    ["providerUnauthorized", "agent.guestHint.signIn"],
    ["localBackend.unreachable", "agent.guestHint.unavailable"],
  ])("maps %s", (errorCode, key) => {
    const html = render({ error: "Something failed", errorCode, signedIn: false });
    expect(html).toContain(key);
  });

  it("keeps the raw message and adds no hint for an unknown code", () => {
    const html = render({ error: "Raw upstream detail", errorCode: "mysteryCode", signedIn: false });
    expect(html).toContain("Raw upstream detail");
    expect(html).not.toContain('data-testid="agent-guest-hint"');
  });
});
