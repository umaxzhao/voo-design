import { useDesignStore } from "../../../store/design_store.js";
import { AI_GEN_TYPES } from "./welcome_constants.js";
import { openSignIn as openSignInAction } from "../agent-panel/sign_in.js";
import { guestHintNeedsAccount } from "../agent-panel/guest_hints.js";
import { resolvedErrorCode } from "../../error_text.js";

export function useWelcomePromptSubmit({
  promptText,
  setPromptText,
  activePill,
  attachments,
  references,
  submitting,
  setSubmitting,
  setConfigNotice,
  styleId,
  designSystemId,
  modelId,
  size,
  candidates,
  locale,
  t,
  openAgentSettings,
  openSignIn = openSignInAction,
  handleCreateNew,
}) {
  const handlePromptSubmit = async (event) => {
    event?.preventDefault();
    if (submitting || references.isReading) return;
    const activePreset =
      AI_GEN_TYPES.find((item) => item.id === activePill) || AI_GEN_TYPES[0];
    const userPrompt =
      promptText.trim() ||
      (attachments.some((item) => item.kind === "image")
        ? t("welcome.prompt.recreatePrompt")
        : "");
    const docLabel = userPrompt
      ? userPrompt.slice(0, 24)
      : t(activePreset.label);

    setSubmitting(true);
    setConfigNotice(null);
    try {
      if (!userPrompt && !attachments.some((item) => item.kind === "image")) {
        handleCreateNew?.();
        return;
      }
      const { composerGenerationIntent, designSystemById } =
        await import("./generation_intent.js");
      let designMdOverride = null;
      if (userPrompt && designSystemById) {
        const picked = designSystemById(designSystemId);
        if (picked?.cardUrl) {
          const { loadStringersCardMd } = await import("../../editor/stringers_card_loader.js");
          designMdOverride = await loadStringersCardMd(picked);
        }
      }
      const intent = composerGenerationIntent({
        preset: activePreset,
        prompt: userPrompt,
        styleId,
        designSystemId,
        designMdOverride,
        modelId,
        size,
        attachments,
        candidates,
        locale,
        t,
      });
      try {
        const { resolveAgentProvider } = await import(
          "../../agent/agent_provider.js"
        );
        await resolveAgentProvider(intent.modelId);
      } catch (failure) {
        // The notice carries its own next step. A model that needs an account
        // is fixed by signing in: the Providers tab has no sign-in, so sending
        // a signed-out visitor there leaves them at a dead end.
        const needsAccount = guestHintNeedsAccount(
          resolvedErrorCode(failure),
        );
        const notice = needsAccount
          ? {
              text: t("agent.guestHint.signIn"),
              labelKey: "user.signIn",
              onOpen: openSignIn,
            }
          : {
              text: t("welcome.prompt.configNeeded"),
              labelKey: "welcome.prompt.openSettings",
              onOpen: openAgentSettings,
            };
        setConfigNotice(notice);
        notice.onOpen();
        return;
      }
      intent.label = docLabel;
      intent.category = activePreset.category;
      const store = useDesignStore.getState();
      store.newVooProject({
        label: docLabel,
        width: size?.width ?? activePreset.width,
        height: size?.height ?? activePreset.height,
        canvasType: activePreset.type,
      });
      store.setPendingGeneration(intent);
      setPromptText("");
      references.clearAttachments();
    } finally {
      setSubmitting(false);
    }
  };

  return { handlePromptSubmit };
}
