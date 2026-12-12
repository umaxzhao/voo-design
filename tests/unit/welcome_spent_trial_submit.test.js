import { beforeEach, describe, expect, it, vi } from "vitest";

// The submit path talks to these modules only through dynamic imports; mock
// them so the test can see whether a request was ever started.
vi.mock("../../src/canvas/agent/agent_provider.js", () => ({
  resolveAgentProvider: vi.fn(async () => ({})),
}));
vi.mock("../../src/canvas/components/welcome_dashboard/generation_intent.js", () => ({
  composerGenerationIntent: vi.fn(({ modelId }) => ({ modelId })),
  designSystemById: vi.fn(() => null),
}));
// Creating the project is the side effect a blocked submit must not have.
vi.mock("../../src/store/design_store.js", () => {
  const state = { newVooProject: vi.fn(), setPendingGeneration: vi.fn() };
  return { useDesignStore: { getState: () => state } };
});

import { resolveAgentProvider } from "../../src/canvas/agent/agent_provider.js";
import { useDesignStore } from "../../src/store/design_store.js";
import { useUserStore } from "../../src/canvas/store/user_store.js";
import { useWelcomePromptSubmit } from "../../src/canvas/components/welcome_dashboard/use_welcome_prompt_submit.js";

const t = (key) => key;

function runSubmit(overrides = {}) {
  const openSignIn = vi.fn();
  const setConfigNotice = vi.fn();
  const setSubmitting = vi.fn();
  const { handlePromptSubmit } = useWelcomePromptSubmit({
    promptText: "draw a poster",
    setPromptText: vi.fn(),
    activePill: "landing",
    attachments: [],
    references: { isReading: false, clearAttachments: vi.fn() },
    submitting: false,
    setSubmitting,
    setConfigNotice,
    styleId: "auto",
    designSystemId: "auto",
    modelId: "credits::voo-trial",
    size: null,
    candidates: 1,
    locale: "en",
    t,
    openAgentSettings: vi.fn(),
    openSignIn,
    handleCreateNew: vi.fn(),
    ...overrides,
  });
  return { handlePromptSubmit, openSignIn, setConfigNotice };
}

beforeEach(() => {
  vi.clearAllMocks();
  useUserStore.setState({ user: { isLoggedIn: false }, creditsBalance: null });
});

// The welcome picker already tells a guest the trial is used up and offers
// sign-in, but the Create action still made a project and started a request
// the server was certain to refuse. The submit should honour the same state.
describe("submitting from the welcome composer with a spent trial", () => {
  it.each(["credits::voo-trial", "voo-trial"])("offers sign-in for a spent %s", async (modelId) => {
    useUserStore.setState({ user: { isLoggedIn: false }, creditsBalance: 0 });
    const { handlePromptSubmit, openSignIn, setConfigNotice } = runSubmit({ modelId });

    await handlePromptSubmit({ preventDefault: () => {} });

    expect(openSignIn).toHaveBeenCalledTimes(1);
    expect(setConfigNotice).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "agent.guestHint.credits",
        labelKey: "credits.signInToContinue",
        onOpen: openSignIn,
      }),
    );
    expect(resolveAgentProvider).not.toHaveBeenCalled();
    expect(useDesignStore.getState().newVooProject).not.toHaveBeenCalled();
  });

  it("lets a guest use another provider's model with the same name", async () => {
    useUserStore.setState({ creditsBalance: 0 });
    const modelId = "custom::voo-trial";
    const { handlePromptSubmit, openSignIn } = runSubmit({ modelId });

    await handlePromptSubmit();

    expect(resolveAgentProvider).toHaveBeenCalledWith(modelId);
    expect(useDesignStore.getState().newVooProject).toHaveBeenCalled();
    expect(openSignIn).not.toHaveBeenCalled();
  });

  it("still submits while the trial has credits left", async () => {
    useUserStore.setState({ user: { isLoggedIn: false }, creditsBalance: 5 });
    const { handlePromptSubmit, openSignIn } = runSubmit();

    await handlePromptSubmit({ preventDefault: () => {} });

    expect(resolveAgentProvider).toHaveBeenCalledWith("credits::voo-trial");
    expect(useDesignStore.getState().newVooProject).toHaveBeenCalled();
    expect(openSignIn).not.toHaveBeenCalled();
  });

  it("does not treat a signed-in account's empty balance as a spent trial", async () => {
    useUserStore.setState({ user: { isLoggedIn: true }, creditsBalance: 0 });
    const { handlePromptSubmit, openSignIn } = runSubmit();

    await handlePromptSubmit({ preventDefault: () => {} });

    expect(resolveAgentProvider).toHaveBeenCalled();
    expect(openSignIn).not.toHaveBeenCalled();
  });
});
