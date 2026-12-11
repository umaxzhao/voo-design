import { useCallback, useEffect, useRef, useState } from "react";
import { VOO_CLOUD_DEFAULT_AGENT_MODEL, VOO_TRIAL_MODEL_ID } from "../onboarding/account_defaults.js";
import PropTypes from "prop-types";
import { ArrowUp, ChevronDown, History, PanelLeft, Pencil, Plus } from "lucide-react";
import { getDesignBotById, getDesignBotRole } from "../../../shared/agent_persona.js";
import ToolCallCard from "../tool_call_card.jsx";
import AgentModelLabel from "./agent_model_label.jsx";
import AgentModelMenu from "./agent_model_menu.jsx";
import AgentContextChip from "./agent_context_chip.jsx";
import PromptImageAttachments from "../prompt_image_attachments.jsx";
import AgentAttachControl from "./agent_attach_control.jsx";
import AgentSelectionSuggestions, { appendSuggestion } from "./agent_selection_suggestions.jsx";
import ReasoningEffortControl from "./reasoning_effort_control.jsx";
import { gpuQueueLabel, useGpuQueue } from "./use_gpu_queue.js";
import AssistantMessageCopy from "./assistant_message_copy.jsx";
import AgentSessionHistory from "./agent_session_history.jsx";
import DesignBotAvatar from "./design_bot_avatar.jsx";
import DesignBotMenu from "./design_bot_menu.jsx";
import EditorTooltip from "../editor_tooltip.jsx";
import StaleDocumentNotice from "./stale_document_notice.jsx";
import MessageBotBadge from "./message_bot_badge.jsx";
import ComposerBotIdentity from "./composer_bot_identity.jsx";
import { composerKeyAction } from "./composer_keyboard.js";
import { promptHistoryFromTranscript, promptRecallAction, recallPrompt } from "./composer_history.js";
import { findRetryTarget } from "../../agent/retry_target.js";
import AgentBusyStatus from "./agent_busy_status.jsx";

/** Starter prompts shown on an empty conversation; each fills the composer. */
const SUGGESTION_KEYS = [
  "agent.panel.suggestion.poster",
  "agent.panel.suggestion.layers",
  "agent.panel.suggestion.palette",
];

/** Icon-only header control. The label doubles as the tooltip and accessible name. */
function HeaderButton({ label, onClick, active = false, expanded, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      className={`flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-white ${
        active ? "bg-white/[0.08] text-white" : ""
      }`}
    >
      {children}
    </button>
  );
}



HeaderButton.propTypes = {
  label: PropTypes.string.isRequired,
  onClick: PropTypes.func.isRequired,
  active: PropTypes.bool,
  expanded: PropTypes.bool,
  children: PropTypes.node.isRequired,
};

/** Presentation for the Design Bot conversation and its single model-picker entry. */
/** A signed-out visitor cannot top up; the hint names the next useful step. */
const GUEST_HINT = {
  // Connection
  networkInterrupted: "agent.guestHint.network",
  agentNetworkError: "agent.guestHint.network",
  providerNetworkError: "agent.guestHint.network",
  // Capacity
  tooManyRequests: "agent.guestHint.busy",
  providerQuota: "agent.guestHint.busy",
  providerUpstreamTimeout: "agent.guestHint.busy",
  providerServerBusy: "agent.guestHint.unavailable",
  providerChannelUnavailable: "agent.guestHint.unavailable",
  agentHttpError: "agent.guestHint.unavailable",
  "localBackend.unreachable": "agent.guestHint.unavailable",
  // Reply stopped early: nothing was lost, so retry is the next step.
  streamInterrupted: "agent.guestHint.retry",
  agentStreamStalled: "agent.guestHint.retry",
  agentNoCanvasContent: "agent.guestHint.retry",
  // The request itself needs a different shape.
  agentContextOverflow: "agent.guestHint.context",
  agentStepLimit: "agent.guestHint.steps",
  // Credits: the sign-in button sits next to this line.
  insufficientCredits: "agent.guestHint.credits",
  // Codes the backend itself emits (provider_credentials.providerErrorCode).
  modelNotPriced: "agent.guestHint.model",
  upstreamNotConfigured: "agent.guestHint.unavailable",
  // Model choice / setup
  providerModelNotFound: "agent.guestHint.model",
  providerNotConfigured: "agent.guestHint.model",
  providerKeyRequired: "agent.guestHint.setup",
  providerKeyRequiredForBaseUrlChange: "agent.guestHint.setup",
  agentNotConfigured: "agent.guestHint.setup",
  providerUnauthorized: "agent.guestHint.signIn",
  notSignedIn: "agent.guestHint.signIn",
  loginRequired: "agent.guestHint.signIn",
  // The request needs a different shape or another surface
  providerModerationBlocked: "agent.guestHint.blocked",
  "agent.connection.desktopOnly": "agent.guestHint.desktop",
  // Media generation shares the same wording as chat.
  generateImageFailed: "agent.guestHint.retry",
  generateImageNoResult: "agent.guestHint.retry",
  generateImageTimeout: "agent.guestHint.busy",
  mediaGenerationIncomplete: "agent.guestHint.retry",
  mediaCollectionIncomplete: "agent.guestHint.retry",
  noImage: "agent.guestHint.retry",
  noVideo: "agent.guestHint.retry",
  jobTimeout: "agent.guestHint.busy",
  videoDurationInvalid: "agent.guestHint.video",
  videoDurationUnsupported: "agent.guestHint.video",
  // Not retryable as-is: the input, format or setup must change.
  emptyPrompt: "agent.guestHint.adjust",
  noText: "agent.guestHint.adjust",
  textUnsupported: "agent.guestHint.adjust",
  layoutParse: "agent.guestHint.adjust",
  layoutNoHtml: "agent.guestHint.adjust",
  layoutModuleLoad: "agent.guestHint.adjust",
  layoutReferenceMissing: "agent.guestHint.adjust",
  layoutReferenceUnreadable: "agent.guestHint.adjust",
  layoutReferenceVisionRequired: "agent.guestHint.model",
  providerUnsupportedMedia: "agent.guestHint.format",
  providerTransparentFormatRequired: "agent.guestHint.format",
  providerModelRequired: "agent.guestHint.model",
  providerInvalidBaseUrl: "agent.guestHint.setup",
  providerHostDenied: "agent.guestHint.setup",
  providerUnsupported: "agent.guestHint.setup",
  providerStorageUnavailable: "agent.guestHint.setup",
  // Retryable provider failures
  providerRequestFailed: "agent.guestHint.retry",
  replyIncomplete: "agent.guestHint.retry",
  staleReply: "agent.guestHint.retry",
  layerMaskNotReady: "agent.guestHint.retry",
  providerInvalidResponse: "agent.guestHint.retry",
  providerJobFailed: "agent.guestHint.retry",
  providerNoResult: "agent.guestHint.retry",
  mediaUploadNetworkError: "agent.guestHint.network",
  providerTimeout: "agent.guestHint.busy",
  quotaExceeded: "agent.guestHint.busy",
  noRepaintRouteAvailable: "agent.guestHint.unavailable",
  localModelUnavailable: "agent.guestHint.unavailable",
  "localBackend.blockedByHttps": "agent.guestHint.unavailable",
  "cli.notInstalled": "agent.guestHint.unavailable",
  "cli.bridgeDisconnected": "agent.guestHint.unavailable",
  "cli.connectionClosed": "agent.guestHint.unavailable",
  "cli.failed": "agent.guestHint.unavailable",
};

/**
 * Codes that only mean "your credits are gone" whichever surface raised them:
 * a chat turn, an image render or a priced-model check. They share one line so
 * the visitor reads the same next step everywhere; other media failures keep
 * their retry/busy hint, where "quota used up" would simply be untrue.
 */
const CREDITS_HINT_CODES = new Set([
  "insufficientCredits",
  "providerQuota",
  "modelNotPriced",
]);

export function guestHintKey(errorCode) {
  if (CREDITS_HINT_CODES.has(errorCode)) return "agent.guestHint.credits";
  return GUEST_HINT[errorCode] ?? null;
}

export default function AgentPanelView({
  t, activeTitle, activeBot, botMenuOpen, setBotMenuOpen, handleSelectBot,
  historyOpen, setHistoryOpen, setModelMenuOpen,
  startNewSession, onClose, modelMenuOpen, modelGroups, currentModel,
  shownModelId, imageInputSupported = true, imageInputMessage = "",
  localModelLoading = false, localModelName = "",
  reasoningEfforts, reasoningEffort, onSelectReasoningEffort,
  renamingSessionId, renameDraft, setRenamingSessionId, setRenameDraft,
  renameSession,
  handleSelectModel, sessions, activeId, openSession, removeSession,
  isEmpty, setInput, transcript, directions, directionChoice, busy,
  pipelineProgress, streamingText, candidates, keepCandidate,
  activeContext, setActiveContext, cancelled, lastRequest, send,
  error, errorCode = null, configError, creditsError, staleNotice, onDismissStaleNotice,
  signedIn = true, creditsBalance = null,
  onSubmit, input, onKeyDown, turnRef, references,
  onRetryStuck, onResume, canResume = false,
  onCancelTurn, onRetryLastReply, onEditLastPrompt,
}) {
  const composerRef = useRef(null);
  const historyIndexRef = useRef(-1);
  const historyDraftRef = useRef("");
  const fileInputRef = useRef(null);
  const modelTriggerRef = useRef(null);
  const botTriggerRef = useRef(null);
  const transcriptScrollRef = useRef(null);
  const closeModelMenu = useCallback(() => setModelMenuOpen(false), [setModelMenuOpen]);
  const closeBotMenu = useCallback(() => setBotMenuOpen?.(false), [setBotMenuOpen]);
  useEffect(() => {
    const el = transcriptScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [transcript.length, busy, streamingText, pipelineProgress?.stage, pipelineProgress?.status]);
  // Cmd/Ctrl+K focuses the composer from anywhere in the panel.
  useEffect(() => {
    const onShortcut = (event) => {
      const action = composerKeyAction({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
      });
      if (action !== "focus") return;
      event.preventDefault();
      composerRef.current?.querySelector("textarea")?.focus();
    };
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, []);
  // After a reply the composer gets the focus back for the next prompt.
  const wasBusyRef = useRef(busy);
  useEffect(() => {
    if (wasBusyRef.current && !busy) composerRef.current?.querySelector("textarea")?.focus();
    wasBusyRef.current = busy;
  }, [busy]);
  const gpuQueue = useGpuQueue({ active: busy });
  const resolvedBot = activeBot ?? getDesignBotById("general");
  const retryTarget = findRetryTarget(transcript);
  const [editingIndex, setEditingIndex] = useState(-1);
  const [editDraft, setEditDraft] = useState("");
  const suggestionKeys = resolvedBot.bot?.suggestionKeys ?? SUGGESTION_KEYS;
  const handleComposerChange = (event) => {
    historyIndexRef.current = -1;
    historyDraftRef.current = "";
    setInput(event.target.value);
  };
  const handleComposerKeyDown = (event) => {
    const action = promptRecallAction({
      key: event.key,
      selectionStart: event.target.selectionStart ?? 0,
      selectionEnd: event.target.selectionEnd ?? 0,
      valueLength: input.length,
      menuOpen: Boolean(modelMenuOpen || botMenuOpen || historyOpen),
    });
    if (action) {
      if (action === "older" && historyIndexRef.current === -1) historyDraftRef.current = input;
      const next = recallPrompt({
        history: promptHistoryFromTranscript(transcript),
        index: historyIndexRef.current,
        draft: historyDraftRef.current,
        direction: action,
      });
      historyIndexRef.current = next.index;
      event.preventDefault();
      if (next.value !== null) setInput(next.value);
      requestAnimationFrame(() => {
        const field = composerRef.current?.querySelector("textarea");
        if (field) field.setSelectionRange(field.value.length, field.value.length);
      });
      return;
    }
    onKeyDown(event);
  };
  useEffect(() => {
    if (input !== "") return;
    historyIndexRef.current = -1;
    historyDraftRef.current = "";
  }, [input]);
  return (
    <section
      data-testid="agent-panel"
      aria-label={t("agent.panel.title")}
      onKeyDown={(event) => {
        if (event.defaultPrevented) return;
        const action = composerKeyAction({ key: event.key, busy });
        if (action === "cancel") {
          event.preventDefault();
          onCancelTurn?.();
        } else if (action === "close") {
          event.preventDefault();
          onClose?.();
        }
      }}
      className="relative flex h-full w-full flex-col overflow-hidden rounded-3xl bg-black text-neutral-100 shadow-panel"
    >
      <header className="flex h-12 shrink-0 items-center gap-1.5 px-3">
        <button
          ref={botTriggerRef}
          type="button"
          onClick={() => {
            setBotMenuOpen?.((open) => !open);
            setHistoryOpen(false);
            setModelMenuOpen(false);
          }}
          aria-label={`${t("agent.bot.switch")}: ${resolvedBot.bot.codename}`}
          title={`${resolvedBot.bot.codename} · ${getDesignBotRole(resolvedBot, t)}`}
          aria-haspopup="menu"
          aria-expanded={Boolean(botMenuOpen)}
          aria-controls={botMenuOpen ? "design-bot-menu" : undefined}
          data-testid="design-bot-trigger"
          className={`flex min-w-0 shrink items-center gap-2 rounded-xl px-2 py-1 text-left transition-colors hover:bg-white/[0.08] ${
            botMenuOpen ? "bg-white/[0.08]" : ""
          }`}
        >
          <DesignBotAvatar bot={resolvedBot} size={20} />
          <span className="truncate text-[12px] font-semibold text-neutral-100" title={resolvedBot.bot.codename}>
            {resolvedBot.bot.codename}
          </span>
          <ChevronDown
            size={13}
            strokeWidth={1.5}
            className="text-neutral-400"
            aria-hidden="true"
          />
        </button>
        {activeTitle ? (
          <h2 className="min-w-0 flex-1 truncate text-[11px] text-neutral-400">
            {activeTitle}
          </h2>
        ) : (
          <span className="min-w-0 flex-1" aria-hidden="true" />
        )}
        <HeaderButton
          label={t("agent.history.title")}
          onClick={() => {
            setHistoryOpen((value) => !value);
            setModelMenuOpen(false);
            setBotMenuOpen?.(false);
          }}
          active={historyOpen}
          expanded={historyOpen}
        >
          <History size={16} strokeWidth={1.5} aria-hidden="true" />
        </HeaderButton>
        <HeaderButton label={t("agent.history.new")} onClick={startNewSession}>
          <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
        </HeaderButton>
        <HeaderButton label={t("agent.panel.collapse")} onClick={onClose}>
          <PanelLeft size={16} strokeWidth={1.5} className="agent-collapse-icon-desktop" aria-hidden="true" />
          <ChevronDown size={16} strokeWidth={1.75} className="agent-collapse-icon-mobile hidden" aria-hidden="true" />
        </HeaderButton>
      </header>

      {botMenuOpen && (
        <DesignBotMenu
          activeBotId={resolvedBot.id}
          onSelect={(id) => handleSelectBot?.(id)}
          onClose={closeBotMenu}
          triggerRef={botTriggerRef}
          t={t}
        />
      )}

      {historyOpen && <AgentSessionHistory {...{
        t, sessions, activeId, openSession, removeSession,
        onClose: () => setHistoryOpen(false),
        renamingSessionId, renameDraft, setRenameDraft, setRenamingSessionId, renameSession,
      }} />}

      <div
        ref={transcriptScrollRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label={t("agent.panel.title")}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-2"
      >
        {isEmpty ? (
          <div className="flex flex-1 flex-col justify-center gap-5">
            <div className="flex flex-col items-center gap-3 text-center">
              <span
                className="voo-ai-fab-icon flex size-16 items-center justify-center"
                data-testid="design-bot-hero"
                data-bot-id={resolvedBot.id}
              >
                <DesignBotAvatar bot={resolvedBot} size={62} animated />
              </span>
              <h2 className="max-w-[280px] text-[15px] leading-snug text-neutral-200">
                {t(resolvedBot.bot.greetingKey)}
              </h2>
            </div>
            {!activeContext && <ul className="flex flex-col gap-2">
              {suggestionKeys.map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => setInput(t(key))}
                    className="w-full truncate rounded-xl bg-white/[0.06] px-3.5 py-2.5 text-left text-[12px] text-neutral-300 transition-colors hover:bg-white/[0.1] hover:text-white"
                  >
                    {t(key)}
                  </button>
                </li>
              ))}
            </ul>}
          </div>
        ) : (
          <ol className="flex flex-col gap-4">
            {transcript.map((item, index) => {
              if (item.kind === "tool") {
                return (
                  <li key={item.call.id ?? index} className="flex max-w-[92%] flex-col items-start gap-1">
                    <MessageBotBadge item={item} t={t} />
                    <ToolCallCard call={item.call} />
                  </li>
                );
              }
              if (item.role === "user") {
                const editing = editingIndex === index;
                const canEdit = !busy && retryTarget?.userIndex === index;
                return (
                  <li
                    key={index}
                    className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-[#262626] px-3.5 py-2.5 text-[12px] leading-relaxed text-neutral-100"
                  >
                    {item.contextBadge && (
                      <div className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-mono text-neutral-300">
                        {typeof item.contextBadge === "string" ? item.contextBadge : (
                          <>
                            <span>{item.contextBadge.label}</span>
                            <AgentModelLabel modelId={item.contextBadge.modelId} size={10} />
                          </>
                        )}
                      </div>
                    )}
                    {editing ? (
                      <div className="flex flex-col gap-1.5">
                        <textarea
                          data-testid="user-message-edit-input"
                          aria-label={t("agent.panel.editPrompt")}
                          value={editDraft}
                          autoFocus
                          rows={3}
                          onChange={(event) => setEditDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key !== "Escape") return;
                            event.preventDefault();
                            event.stopPropagation();
                            setEditingIndex(-1);
                            setEditDraft("");
                          }}
                          className="w-full resize-none rounded-lg bg-black/30 px-2 py-1.5 text-[12px] text-neutral-100 outline-none focus-visible:ring-1 focus-visible:ring-[#E5B2FF]/50"
                        />
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            data-testid="user-message-edit-cancel"
                            onClick={() => { setEditingIndex(-1); setEditDraft(""); }}
                            className="rounded-md px-2 py-1 text-[11px] text-neutral-300 hover:bg-white/10"
                          >
                            {t("common.cancel")}
                          </button>
                          <button
                            type="button"
                            data-testid="user-message-edit-save"
                            onClick={async () => {
                              const edited = await onEditLastPrompt?.(editDraft);
                              if (edited !== false) { setEditingIndex(-1); setEditDraft(""); }
                            }}
                            className="rounded-md bg-white px-2 py-1 text-[11px] font-medium text-black hover:opacity-90"
                          >
                            {t("agent.panel.resend")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div>{item.content}</div>
                    )}
                    {canEdit && !editing ? (
                      <div className="mt-1 flex justify-end">
                        <EditorTooltip title={t("agent.panel.editPrompt")} className="shrink-0">
                        <button
                          type="button"
                          data-testid="user-message-edit"
                          aria-label={t("agent.panel.editPrompt")}
                          title={t("agent.panel.editPrompt")}
                          onClick={() => { setEditingIndex(index); setEditDraft(item.content); }}
                          className="flex size-6 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E5B2FF]/50"
                        >
                          <Pencil size={12} aria-hidden="true" />
                        </button>
                        </EditorTooltip>
                      </div>
                    ) : null}
                  </li>
                );
              }
              return (
                <li key={index} className="flex max-w-[92%] flex-col items-start gap-1 self-start">
                  <MessageBotBadge item={item} t={t} />
                  <div className="w-full rounded-2xl rounded-bl-md bg-[#141414] px-3.5 py-2.5 text-[12px] leading-relaxed text-neutral-200">
                    <div>{item.content}</div>
                    <AssistantMessageCopy content={item.content} t={t} onRetry={!busy && retryTarget?.assistantIndex === index ? onRetryLastReply : undefined} />
                  </div>
                </li>
              );
            })}
            {directions.length > 0 && (
              <li className="flex flex-wrap gap-1.5" aria-label={t("agent.authoring.directions")}>
                {directions.map(direction => (
                  <button key={direction.id} type="button" title={`${direction.mood} — ${direction.layoutIdea}`} onClick={() => directionChoice.current?.(direction.id)} className="rounded-full px-2.5 py-1 text-[11px] text-neutral-200 hover:bg-white/10">
                    {direction.name}
                  </button>
                ))}
              </li>
            )}
            {busy && (
              <AgentBusyStatus
                bot={resolvedBot}
                t={t}
                pipelineProgress={pipelineProgress}
                streamingText={streamingText}
                localModelLoading={localModelLoading}
                localModelName={localModelName}
              />
            )}
          </ol>
        )}
      <AgentSelectionSuggestions context={activeContext} busy={busy} t={t}
        onPick={(prompt) => {
          setInput((current) => appendSuggestion(current, prompt));
          composerRef.current?.querySelector("textarea")?.focus();
        }} />
      </div>

      {candidates.length > 1 && !busy && (
        <div className="mx-4 mb-2 rounded-xl bg-white/[0.04] p-2">
          <p className="mb-1 text-[11px] text-neutral-400">{t("agent.panel.variantsTitle")}</p>
          <div className="flex flex-wrap gap-1.5">
            {candidates.map((candidate) => (
              <button
                key={`${candidate.index}:${candidate.frameId ?? "?"}`}
                type="button"
                onClick={() => keepCandidate(candidate)}
                className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-neutral-200 transition-colors hover:bg-[#E5B2FF]/20 hover:text-white"
              >
                {t("agent.panel.keepVariant", { n: candidate.index + 1 })}
              </button>
            ))}
          </div>
        </div>
      )}

      {!busy && cancelled && (
        <p role="status" className="mx-4 mb-2 text-[12px] text-neutral-400">{t("agent.panel.cancelled")}</p>
      )}
      {!busy && lastRequest && (Boolean(error) || cancelled) && (
        <div className="mx-4 mb-2 flex gap-2 text-[12px]">
          <button type="button" className="rounded-lg px-3 py-2 text-neutral-300 hover:bg-white/10"
            onClick={() => send(lastRequest.text, lastRequest.context, undefined, lastRequest.generation, lastRequest.attachments)}>{t("agent.panel.retry")}</button>
          {cancelled && canResume && <button type="button" className="rounded-lg px-3 py-2 text-neutral-300 hover:bg-white/10"
            data-testid="agent-resume"
            onClick={onResume ?? (() => send(`${lastRequest.text}\n\n${t("agent.panel.resumePrompt")}`, lastRequest.context, lastRequest, lastRequest.generation, lastRequest.attachments))}>{t("agent.panel.resume")}</button>}
        </div>
      )}
      <StaleDocumentNotice notice={staleNotice} onDismiss={onDismissStaleNotice} t={t} />
      {(shownModelId === VOO_CLOUD_DEFAULT_AGENT_MODEL ||
        String(shownModelId).endsWith(`::${VOO_TRIAL_MODEL_ID}`) ||
        shownModelId === VOO_TRIAL_MODEL_ID) &&
      typeof creditsBalance === "number" ? (
        <div
          data-testid="agent-credits-balance"
          className="mx-4 mb-2 text-[11px] text-neutral-400"
        >
          {t("agent.creditsRemaining", { count: creditsBalance })}
        </div>
      ) : null}
      {error && (
        <div
          role="alert"
          data-testid={creditsError ? "agent-credits-notice" : undefined}
          className={`mx-4 mb-2 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[12px] ${
            creditsError
              ? "bg-amber-500/10 text-amber-200"
              : "bg-rose-500/10 text-rose-400"
          }`}
        >
          <span className="min-w-0 flex-1">
            {error}
            {!signedIn && guestHintKey(creditsError ? "insufficientCredits" : errorCode) ? (
              <span data-testid="agent-guest-hint" className="mt-0.5 block text-[11px] opacity-80">
                {t(guestHintKey(creditsError ? "insufficientCredits" : errorCode))}
              </span>
            ) : null}
          </span>
          {creditsError && signedIn && (
            <button
              type="button"
              data-testid="agent-credits-recharge-btn"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("voo:open-settings", { detail: { tab: "general" } }),
                )
              }
              className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-black transition-opacity hover:opacity-90"
            >
              {t("credits.goToRecharge") || t("credits.rechargeButton")}
            </button>
          )}
          {creditsError && !signedIn && (
            <button
              type="button"
              data-testid="agent-credits-signin-btn"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("voo:open-settings", { detail: { tab: "account" } }),
                )
              }
              className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-black transition-opacity hover:opacity-90"
            >
              {t("credits.signInToContinue")}
            </button>
          )}
          {configError && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("voo:open-onboarding"))}
              className="shrink-0 rounded-lg bg-rose-500/15 px-2.5 py-1 text-rose-200 transition-colors hover:bg-rose-500/25"
            >
              {t("agent.panel.configureAgent")}
            </button>
          )}
        </div>
      )}
      {busy && !gpuQueue.known && (
        <div
          role="alert"
          data-testid="agent-queue-unavailable"
          className="mx-4 mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300"
        >
          <span className="min-w-0 flex-1">{t("agent.queue.unavailableError")}</span>
          {onRetryStuck && (
            <button type="button" data-testid="agent-queue-retry" onClick={onRetryStuck} className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] hover:bg-white/20">
              {t("agent.panel.retry")}
            </button>
          )}
          <button type="button" data-testid="agent-queue-cancel" onClick={() => turnRef.current?.abort()} className="shrink-0 rounded-lg px-2.5 py-1 text-[11px] hover:bg-white/10">
            {t("agent.plan.review.cancel")}
          </button>
        </div>
      )}
      <form ref={composerRef} onSubmit={onSubmit} onPaste={references?.onPaste} className="prompt-composer agent-composer relative mx-3 shrink-0 mb-3 rounded-2xl p-3">
        {references && <PromptImageAttachments references={references} t={t} />}
        <AgentContextChip context={activeContext} onDetach={() => setActiveContext(null)} t={t} />
        {modelMenuOpen && (
          <AgentModelMenu currentModel={currentModel} groups={modelGroups}
            onSelect={handleSelectModel} onClose={closeModelMenu}
            triggerRef={modelTriggerRef} composerRef={composerRef} />
        )}
        <div className="relative">
          <ComposerBotIdentity bot={resolvedBot} t={t} />
          <textarea
            aria-label={t("agent.panel.placeholder")}
            placeholder={t(activeContext ? "agent.panel.selectionPlaceholder" : "agent.panel.placeholder")}
            value={input}
            onChange={handleComposerChange}
            onKeyDown={handleComposerKeyDown}
            rows={3}
            className="w-full resize-none bg-transparent pl-16 text-xs max-sm:text-[15px] leading-relaxed text-neutral-100 placeholder-neutral-400 focus:outline-none"
          />
        </div>
        {references && !imageInputSupported && imageInputMessage ? (
          <p role="note" className="pt-1 text-[10px] leading-4 text-neutral-500">{imageInputMessage}</p>
        ) : null}
        <div className="flex items-center gap-2 pt-2">
          {currentModel && (
            <button
              type="button"
              onClick={() => {
                setModelMenuOpen((open) => !open);
                setHistoryOpen(false);
                setBotMenuOpen?.(false);
              }}
              ref={modelTriggerRef}
              title={shownModelId && shownModelId !== currentModel ? `${currentModel} → ${shownModelId}` : currentModel}
              aria-label={`${t("agent.panel.selectModel")}: ${currentModel}`}
              aria-haspopup="menu"
              aria-expanded={modelMenuOpen}
              aria-controls={modelMenuOpen ? "agent-model-menu" : undefined}
              data-testid="agent-composer-model-pill"
              className="max-w-[220px] truncate rounded-lg bg-white/[0.05] px-2 py-1 text-[11px] text-neutral-400 hover:bg-white/[0.1] hover:text-neutral-200 transition-colors"
            >
              <AgentModelLabel modelId={shownModelId || currentModel} size={12} />
            </button>
          )}
          {references && <AgentAttachControl references={references} supported={imageInputSupported} message={imageInputMessage} t={t} />}
          <span className="min-w-0 flex-1" aria-hidden="true" />
          <ReasoningEffortControl
            efforts={reasoningEfforts}
            value={reasoningEffort}
            onChange={onSelectReasoningEffort}
            t={t}
          />
          {busy && (
            <span
              data-testid="agent-gpu-queue"
              className="max-w-[160px] truncate rounded-lg px-2 py-1 text-[10px] tabular-nums text-neutral-400"
            >
              {gpuQueue?.known ? gpuQueueLabel(gpuQueue, t) : ""}
            </span>
          )}
          {busy && (
            <button
              type="button"
              onClick={() => turnRef.current?.abort()}
              data-testid="agent-cancel"
              className="rounded-lg px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10"
            >
              {t("agent.plan.review.cancel")}
            </button>
          )}
          <EditorTooltip title={t("agent.panel.send")} className="shrink-0">
            <button
              type="submit"
              disabled={busy || references?.isReading || (!input.trim() && !references?.attachments.length)}
              aria-label={t("agent.panel.send")}
              title={t("agent.panel.send")}
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#E5B2FF] text-black transition-colors hover:bg-[#eed0ff] disabled:opacity-40"
            >
              <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </EditorTooltip>
        </div>
      </form>
    </section>
  );
}

AgentPanelView.propTypes = {
  references: PropTypes.object,
  shownModelId: PropTypes.string,
  imageInputSupported: PropTypes.bool,
  imageInputMessage: PropTypes.string,
  localModelLoading: PropTypes.bool,
  localModelName: PropTypes.string,
  t: PropTypes.func.isRequired,
  activeTitle: PropTypes.string,
  activeBot: PropTypes.object,
  botMenuOpen: PropTypes.bool,
  setBotMenuOpen: PropTypes.func,
  handleSelectBot: PropTypes.func,
  historyOpen: PropTypes.bool,
  setHistoryOpen: PropTypes.func.isRequired,
  setModelMenuOpen: PropTypes.func.isRequired,
  startNewSession: PropTypes.func.isRequired,
  onClose: PropTypes.func,
  modelMenuOpen: PropTypes.bool,
  modelGroups: PropTypes.array.isRequired,
  currentModel: PropTypes.string,
  reasoningEfforts: PropTypes.arrayOf(PropTypes.string),
  reasoningEffort: PropTypes.string,
  onSelectReasoningEffort: PropTypes.func,
  renamingSessionId: PropTypes.string,
  renameDraft: PropTypes.string,
  setRenamingSessionId: PropTypes.func,
  setRenameDraft: PropTypes.func,
  renameSession: PropTypes.func,
  handleSelectModel: PropTypes.func.isRequired,
  sessions: PropTypes.array.isRequired,
  activeId: PropTypes.string,
  openSession: PropTypes.func.isRequired,
  removeSession: PropTypes.func.isRequired,
  isEmpty: PropTypes.bool,
  setInput: PropTypes.func.isRequired,
  transcript: PropTypes.array.isRequired,
  directions: PropTypes.array.isRequired,
  directionChoice: PropTypes.object.isRequired,
  busy: PropTypes.bool,
  pipelineProgress: PropTypes.object,
  streamingText: PropTypes.string,
  candidates: PropTypes.array.isRequired,
  keepCandidate: PropTypes.func.isRequired,
  activeContext: PropTypes.object,
  setActiveContext: PropTypes.func.isRequired,
  cancelled: PropTypes.bool,
  onRetryStuck: PropTypes.func,
  onResume: PropTypes.func,
  canResume: PropTypes.bool,
  lastRequest: PropTypes.object,
  send: PropTypes.func.isRequired,
  error: PropTypes.string,
  configError: PropTypes.bool,
  creditsError: PropTypes.bool,
  signedIn: PropTypes.bool,
  creditsBalance: PropTypes.number,
  errorCode: PropTypes.string,
  shownModelId: PropTypes.string,
  staleNotice: PropTypes.object,
  onDismissStaleNotice: PropTypes.func,
  onSubmit: PropTypes.func.isRequired,
  input: PropTypes.string,
  onKeyDown: PropTypes.func.isRequired,
  turnRef: PropTypes.object.isRequired,
  onCancelTurn: PropTypes.func,
  onRetryLastReply: PropTypes.func,
  onEditLastPrompt: PropTypes.func,
};
