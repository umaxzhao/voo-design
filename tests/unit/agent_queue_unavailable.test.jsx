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

  it("brings the sign-in button with the credits hint on a quota failure", () => {
    // The hint says the free trial is used up and asks the visitor to sign in,
    // but a quota code never sets creditsError, so the button was missing.
    const html = render({ error: "Something failed", errorCode: "providerQuota", signedIn: false });
    expect(html).toContain("agent.guestHint.credits");
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
  });

  it("brings the sign-in button with the sign-in hint too", () => {
    // The hint's whole next step is signing in, and this code sets neither
    // creditsError nor configError, so the line had no action at all.
    const html = render({ error: "Something failed", errorCode: "providerUnauthorized", signedIn: false });
    expect(html).toContain("agent.guestHint.signIn");
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
  });

  it("shows one sign-in button when the failure is also a config error", () => {
    // notSignedIn is both: two sign-in buttons on one banner would be a puzzle.
    const html = render({
      error: "Please sign in first.", errorCode: "notSignedIn", signedIn: false, configError: true,
    });
    expect(html).toContain('data-testid="agent-config-signin-btn"');
    expect(html).not.toContain('data-testid="agent-credits-signin-btn"');
  });
});

describe("free trial quota and guest error hints", () => {
  it("shows the remaining credits for the free trial model", () => {
    const html = render({ shownModelId: "credits::voo-trial", creditsBalance: 42 });
    expect(html).toContain('data-testid="agent-credits-balance"');
    expect(html).toContain("agent.creditsRemaining");
  });

  it("keeps the trial line for a guest who picked another model", () => {
    // The balance is the free trial's, not the current model's: a guest keeps
    // it in view after switching to a local model, or the only line that says
    // how much trial is left vanishes with the model.
    const html = render({ shownModelId: "local::qwen4-max", creditsBalance: 42, signedIn: false });
    expect(html).toContain('data-testid="agent-credits-balance"');
  });

  it("does not label another provider's same-named model as the trial when signed in", () => {
    const html = render({ shownModelId: "custom::voo-trial", creditsBalance: 42, signedIn: true });
    expect(html).not.toContain('data-testid="agent-credits-balance"');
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

  it("offers the sign-in the unavailable hint promises a guest", () => {
    // "The service is unavailable right now. Retry shortly, or sign in for
    // another route." names sign-in as the way forward, yet this hint was
    // left out of the account-required set, so the banner had no button to
    // take it — the same dead end the other sign-in hints no longer have.
    const html = render({ error: "Service busy", errorCode: "providerServerBusy", signedIn: false });
    expect(html).toContain("agent.guestHint.unavailable");
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
  });

  it("offers it for the other routes that share the unavailable copy", () => {
    const html = render({ error: "Engine down", errorCode: "localBackend.unreachable", signedIn: false });
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
  });

  it("keeps one sign-in action when a paid model is selected too", () => {
    // The error banner and the composer's model row must not both offer a
    // sign-in for the same failure.
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::gpt-6-luna", creditsBalance: 12,
      error: "Service busy", errorCode: "providerServerBusy",
    });
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
    expect(html).not.toContain('data-testid="agent-model-signin-btn"');
  });

  it("keeps that action off for a signed-in user", () => {
    const html = render({ error: "Service busy", errorCode: "providerServerBusy", signedIn: true });
    expect(html).not.toContain('data-testid="agent-credits-signin-btn"');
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

describe("guest hints vs the known error codes", () => {
  it("never returns an unknown hint for a known code", async () => {
    const { knownErrorCodes } = await import("../../src/canvas/error_text.js");
    const { guestHintKey } = await import("../../src/canvas/components/agent-panel/agent_panel_view.jsx");
    const codes = knownErrorCodes();
    expect(codes.length).toBeGreaterThan(20);
    for (const code of codes) {
      const hint = guestHintKey(code);
      expect(hint === null || hint.startsWith("agent.guestHint."), code).toBe(true);
    }
  });

  it("covers every agent-facing code", async () => {
    const { guestHintKey } = await import("../../src/canvas/components/agent-panel/agent_panel_view.jsx");
    for (const code of ["networkInterrupted", "streamInterrupted", "tooManyRequests",
      "providerQuota", "providerServerBusy", "providerUpstreamTimeout",
      "agentContextOverflow", "agentStepLimit", "providerModelNotFound",
      "providerUnauthorized", "localBackend.unreachable", "agentNotConfigured",
      "providerKeyRequired", "providerModerationBlocked", "agent.connection.desktopOnly",
      "providerTimeout", "noRepaintRouteAvailable", "cli.bridgeDisconnected"]) {
      expect(guestHintKey(code), code).toBeTruthy();
    }
  });

  it("falls back to the raw text for an unmapped code", async () => {
    const { guestHintKey } = await import("../../src/canvas/components/agent-panel/agent_panel_view.jsx");
    expect(guestHintKey("unknownCode")).toBeNull();
    const html = render({ error: "Raw upstream detail", errorCode: "unknownCode", signedIn: false });
    expect(html).toContain("Raw upstream detail");
    expect(html).not.toContain('data-testid="agent-guest-hint"');
  });
});

describe("guest guidance for exhausted credits", () => {
  it("tells a signed-out visitor what signing in unlocks", () => {
    const html = render({ creditsError: true, error: "Out of VOO credits", signedIn: false });
    expect(html).toContain("agent.guestHint.credits");
  });

  it("does not tell a signed-in user to sign in", () => {
    const html = render({ creditsError: true, error: "Out of VOO credits", signedIn: true });
    expect(html).not.toContain("agent.guestHint.credits");
  });

  it("maps the backend's own provider codes", async () => {
    const { guestHintKey } = await import("../../src/canvas/components/agent-panel/agent_panel_view.jsx");
    // providerErrorCode() in shared/providers/provider_credentials.js emits these.
    for (const code of ["modelNotPriced", "upstreamNotConfigured", "notSignedIn", "tooManyRequests"]) {
      expect(guestHintKey(code), code).toBeTruthy();
    }
  });
});

describe("guest hints for media generation", () => {
  it.each([
    ["generateImageFailed", "agent.guestHint.retry"],
    ["generateImageTimeout", "agent.guestHint.busy"],
    ["generateImageNoResult", "agent.guestHint.retry"],
    ["mediaGenerationIncomplete", "agent.guestHint.retry"],
    ["mediaCollectionIncomplete", "agent.guestHint.retry"],
    ["videoDurationInvalid", "agent.guestHint.video"],
    ["videoDurationUnsupported", "agent.guestHint.video"],
    ["noImage", "agent.guestHint.retry"],
    ["noVideo", "agent.guestHint.retry"],
    ["jobTimeout", "agent.guestHint.busy"],
  ])("maps %s", (errorCode, key) => {
    const html = render({ error: "Something failed", errorCode, signedIn: false });
    expect(html).toContain(key);
  });
});

describe("one credits guidance for chat and media", () => {
  it.each(["insufficientCredits", "providerQuota", "modelNotPriced"])(
    "points a guest to sign-in for the credits code %s",
    (errorCode) => {
      const html = render({ error: "Something failed", errorCode, signedIn: false });
      expect(html).toContain("agent.guestHint.credits");
    },
  );

  it("keeps a retry hint for a media failure that is not about credits", () => {
    // "Quota used up" would be wrong for a failed render; retry is the truth.
    const html = render({ error: "Something failed", errorCode: "generateImageFailed", signedIn: false });
    expect(html).toContain("agent.guestHint.retry");
    expect(html).not.toContain("agent.guestHint.credits");
  });
});

describe("media and provider triage", () => {
  // Retryable: the same request can succeed later.
  it.each([
    "providerTimeout", "providerRequestFailed", "providerNoResult", "providerJobFailed",
    "replyIncomplete", "staleReply", "layerMaskNotReady",
  ])("retries %s", (errorCode) => {
    const html = render({ error: "x", errorCode, signedIn: false });
    expect(html).toMatch(/agent\.guestHint\.(retry|busy)/);
  });

  // Not retryable as-is: the request or the setup must change.
  it.each([
    "emptyPrompt", "noText", "textUnsupported", "providerUnsupportedMedia",
    "providerTransparentFormatRequired", "providerModelRequired",
    "providerInvalidBaseUrl", "providerHostDenied", "providerUnsupported",
    "providerStorageUnavailable", "layoutParse", "layoutNoHtml",
  ])("adjusts for %s", (errorCode) => {
    const html = render({ error: "x", errorCode, signedIn: false });
    expect(html).toMatch(/agent\.guestHint\.(adjust|format|setup|model)/);
  });

  // Unknown: nothing invented, the raw message stays.
  it("falls back to the raw text for an unknown media code", () => {
    const html = render({ error: "Raw media detail", errorCode: "mediaMystery", signedIn: false });
    expect(html).toContain("Raw media detail");
    expect(html).not.toContain('data-testid="agent-guest-hint"');
  });
});

describe("first use as a guest", () => {
  it("explains the guest trial on an empty panel", () => {
    const html = render({ isEmpty: true, signedIn: false, transcript: [] });
    expect(html).toContain('data-testid="agent-first-use-hint"');
    expect(html).toContain("agent.firstUse.guest");
  });

  it("shows what is left instead of the first-use greeting when the balance is known", () => {
    const html = render({ isEmpty: true, signedIn: false, transcript: [], shownModelId: "credits::voo-trial", creditsBalance: 12 });
    expect(html).toContain("agent.creditsRemaining");
    // The trial is already in use, so "you can try it" would be stale, and two
    // trial lines must not stack on one screen.
    expect(html).not.toContain('data-testid="agent-first-use-hint"');
  });

  it("does not greet a signed-in user as a guest", () => {
    const html = render({ isEmpty: true, signedIn: true, transcript: [] });
    expect(html).not.toContain("agent.firstUse.guest");
  });

  it.each(["providerUnauthorized", "notSignedIn", "loginRequired"])(
    "does not promise an account-free trial next to the sign-in hint for %s",
    (errorCode) => {
      // The error already says this route needs an account; "you can try VOO
      // Cloud without an account" would contradict it on the same screen.
      const html = render({
        isEmpty: true, signedIn: false, transcript: [],
        error: "Something failed", errorCode,
      });
      expect(html).toContain("agent.guestHint.signIn");
      expect(html).not.toContain('data-testid="agent-first-use-hint"');
    },
  );

  it("still greets a guest whose failure is not about an account", () => {
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      error: "Offline", errorCode: "networkInterrupted",
    });
    expect(html).toContain("agent.guestHint.network");
    expect(html).toContain('data-testid="agent-first-use-hint"');
  });

  it("keeps the trial greeting on the free trial model", () => {
    const html = render({ isEmpty: true, signedIn: false, transcript: [], shownModelId: "credits::voo-trial" });
    expect(html).toContain("agent.firstUse.guest");
  });

  it("does not promise a free trial on a VOO Cloud model that needs an account", () => {
    // A guest cannot run this model: selecting it fails with notSignedIn, so
    // "you can try VOO Cloud without an account" would be a false promise.
    const html = render({ isEmpty: true, signedIn: false, transcript: [], shownModelId: "credits::gpt-6-luna" });
    expect(html).not.toContain("agent.firstUse.guest");
  });
});

describe("a signed-out visitor whose model needs an account", () => {
  it("offers the sign-in action when the selected model needs an account", () => {
    // A paid VOO Cloud model stays selected after sign-out. The first-use
    // greeting is correctly withheld there, but nothing on screen said why,
    // and the only next step appeared after a failed send.
    const html = render({
      isEmpty: true, signedIn: false, transcript: [], shownModelId: "credits::gpt-6-luna",
    });
    expect(html).toContain("agent.guestHint.signIn");
    expect(html).toContain('data-testid="agent-model-signin-btn"');
  });

  it("keeps that action off the free trial model", () => {
    const html = render({
      isEmpty: true, signedIn: false, transcript: [], shownModelId: "credits::voo-trial",
    });
    expect(html).not.toContain('data-testid="agent-model-signin-btn"');
  });

  it("keeps that action off for a signed-in user", () => {
    const html = render({
      isEmpty: true, signedIn: true, transcript: [], shownModelId: "credits::gpt-6-luna",
    });
    expect(html).not.toContain('data-testid="agent-model-signin-btn"');
  });

  it("offers sign-in instead of the onboarding shortcut", () => {
    // notSignedIn sets configError too, but onboarding cannot sign anyone in:
    // the banner's only action must be the one that fixes the failure.
    const html = render({
      error: "Please sign in first.", errorCode: "notSignedIn", signedIn: false, configError: true,
    });
    expect(html).toContain('data-testid="agent-config-signin-btn"');
    expect(html).not.toContain('data-testid="agent-configure-btn"');
  });

  it("keeps the onboarding shortcut for a real configuration problem", () => {
    const html = render({
      error: "No model configured.", errorCode: "agentNotConfigured", signedIn: false, configError: true,
    });
    expect(html).toContain('data-testid="agent-configure-btn"');
    expect(html).not.toContain('data-testid="agent-config-signin-btn"');
  });
});

describe("one trial line at a time", () => {
  it.each([
    ["insufficientCredits", { creditsError: true }],
    ["providerQuota", {}],
  ])("keeps the first-use greeting off a screen that already explains %s", (errorCode, extra) => {
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      error: "Something failed", errorCode, ...extra,
    });
    // The hint says the trial is used up, so "you can try it for free" would
    // contradict it on the same screen.
    expect(html).toContain("agent.guestHint.credits");
    expect(html).not.toContain('data-testid="agent-first-use-hint"');
  });
});

describe("a guest whose trial balance is used up", () => {
  const count = (html, needle) => html.split(needle).length - 1;

  it("offers sign-in once the balance is zero", () => {
    // The balance line said "0 free credits left" with no next step: the
    // guest only learned what to do after a failed send.
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::voo-trial", creditsBalance: 0,
    });
    expect(html).toContain("agent.guestHint.credits");
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
    expect(html).not.toContain('data-testid="agent-first-use-hint"');
  });

  it("does not call the trial used up while credits remain", () => {
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::voo-trial", creditsBalance: 5,
    });
    expect(html).not.toContain("agent.guestHint.credits");
    expect(html).not.toContain('data-testid="agent-credits-signin-btn"');
  });

  it("keeps the guest sign-in off a signed-in balance", () => {
    const html = render({
      shownModelId: "credits::voo-trial", creditsBalance: 0, signedIn: true,
    });
    expect(html).not.toContain('data-testid="agent-credits-signin-btn"');
  });

  it("does not repeat the credits hint on an error that already carries it", () => {
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::voo-trial", creditsBalance: 0,
      error: "Out of VOO credits", errorCode: "insufficientCredits", creditsError: true,
    });
    expect(count(html, "agent.guestHint.credits")).toBe(1);
    expect(count(html, 'data-testid="agent-credits-signin-btn"')).toBe(1);
  });

  it("still offers sign-in next to a spent balance when the error is not about the account", () => {
    // The error banner carries only the network hint and a retry, so gating the
    // balance line's sign-in on "no error at all" left "0 free credits left"
    // with no next step: the trial is over and only an account continues it.
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::voo-trial", creditsBalance: 0,
      error: "Offline", errorCode: "networkInterrupted",
    });
    expect(html).toContain("agent.guestHint.credits");
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
  });

  it("offers sign-in for a spent trial on a model that is not the trial one", () => {
    const html = render({ shownModelId: "local::qwen4-max", creditsBalance: 0, signedIn: false });
    expect(html).toContain("agent.guestHint.credits");
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
  });

  it("keeps one sign-in action on a model that needs an account too", () => {
    // A spent trial on a paid VOO Cloud model raised the same next step twice:
    // the balance line and the composer's model row each offered a sign-in.
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::gpt-6-luna", creditsBalance: 0,
    });
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
    expect(html).not.toContain('data-testid="agent-model-signin-btn"');
  });

  it("keeps the model's sign-in while the trial still has credits", () => {
    // With credits left, the balance line has nothing to say about the model:
    // only the model row explains why this one needs an account.
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::gpt-6-luna", creditsBalance: 12,
    });
    expect(html).toContain('data-testid="agent-model-signin-btn"');
    expect(html).not.toContain('data-testid="agent-credits-signin-btn"');
  });

  it("keeps the model row off when the error banner already offers sign-in", () => {
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::gpt-6-luna", creditsBalance: 12,
      error: "Something failed", errorCode: "providerUnauthorized",
    });
    expect(html).toContain('data-testid="agent-credits-signin-btn"');
    expect(html).not.toContain('data-testid="agent-model-signin-btn"');
  });

  it("keeps one sign-in action when the error banner already has it", () => {
    const html = render({
      isEmpty: true, signedIn: false, transcript: [],
      shownModelId: "credits::voo-trial", creditsBalance: 0,
      error: "Something failed", errorCode: "providerUnauthorized",
    });
    expect(count(html, "agent.guestHint.signIn")).toBe(1);
    expect(count(html, 'data-testid="agent-credits-signin-btn"')).toBe(1);
  });
});

describe("a guest whose model setup is the missing piece", () => {
  const count = (html, needle) => html.split(needle).length - 1;

  it("offers the Settings action the setup hint names", () => {
    // "Connect a model in Settings first." named a next step the banner did
    // not offer: the configure button was gated on configError, which a
    // provider-setup failure (here, a key the selected route needs) never sets.
    const html = render({
      error: "Enter an API Key", errorCode: "providerKeyRequired", signedIn: false,
    });
    expect(html).toContain("agent.guestHint.setup");
    expect(html).toContain('data-testid="agent-configure-btn"');
  });

  it("keeps that action off a hint that is not about setup", () => {
    const html = render({
      error: "Offline", errorCode: "networkInterrupted", signedIn: false,
    });
    expect(html).not.toContain('data-testid="agent-configure-btn"');
  });

  it("keeps the sign-in action of a sign-in failure", () => {
    // A missing account is not a missing key: the sign-in is the fix, and
    // the onboarding wizard cannot sign anyone in.
    const html = render({
      error: "Please sign in first.", errorCode: "notSignedIn", signedIn: false, configError: true,
    });
    expect(html).toContain('data-testid="agent-config-signin-btn"');
    expect(html).not.toContain('data-testid="agent-configure-btn"');
  });

  it("shows one configure action when the failure is already a config error", () => {
    const html = render({
      error: "No model configured.", errorCode: "agentNotConfigured",
      signedIn: false, configError: true,
    });
    expect(count(html, 'data-testid="agent-configure-btn"')).toBe(1);
  });
});

describe("a guest whose model is unavailable", () => {
  it("offers the Settings action the model hint names", () => {
    // "This model is not available. Pick another one in Settings." named a
    // next step the banner did not offer: a vanished model sets neither
    // configError nor a sign-in code, so there was no button at all.
    const html = render({
      error: "Model not found", errorCode: "providerModelNotFound", signedIn: false,
    });
    expect(html).toContain("agent.guestHint.model");
    expect(html).toContain('data-testid="agent-model-settings-btn"');
  });

  it("keeps that action off a hint that is not about the model", () => {
    const html = render({
      error: "Offline", errorCode: "networkInterrupted", signedIn: false,
    });
    expect(html).not.toContain('data-testid="agent-model-settings-btn"');
  });

  it("opens the tab where the model list actually lives", () => {
    // "Pick another one in Settings" landed on the Assistant tab, which has
    // no model list at all: the models and provider connections live under
    // Providers. The action must open the tab it names.
    const html = render({
      error: "Model not found", errorCode: "providerModelNotFound", signedIn: false,
    });
    expect(html).toContain('data-testid="agent-model-settings-btn"');
    expect(html).toContain('data-settings-tab="providers"');
  });
});
