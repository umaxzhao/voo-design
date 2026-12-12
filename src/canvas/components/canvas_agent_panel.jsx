import { useDesignStore } from "../../store/design_store.js";
import { consumePendingAgentIntent, consumePendingGeneration } from "./pending_agent_intent.js";
import { generationContextText, generationBadgeText, referenceImageContext } from "./welcome_dashboard/generation_intent.js";
import { resolveAgentProvider } from "../agent/agent_provider.js";
import { externalMcpTools } from "../agent/external_mcp_tools.js";
import { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import AgentPanelView from "./agent-panel/agent_panel_view.jsx";
import { usePromptAttachments } from "./use_prompt_attachments.js";
import { useRunningLocalModel } from "./agent-panel/use_running_local_model.js";
import {
  isLocalModelLoading,
  localImageInputState,
} from "./agent-panel/local_runtime_model.js";
import { useI18n } from "../use_i18n.js";
import { getSetting, onSettingChange, setSetting } from "../../shared/settings.js";
import { DEFAULT_AGENT_MODEL } from "../../shared/agent-defaults.js";
import { runAgentTurn } from "../agent/canvas_agent.js";
import { createTurnGuard } from "../agent/turn_verification.js";
import { errorText, resolvedErrorCode } from "../error_text.js";
import { abortable } from "../agent/abortable.js";
import { AGENT_DEFAULTS, AGENT_SETTING, CANVAS_TOOL_SCHEMAS, executeCanvasTool, resolveToolEditor } from "../agent/canvas_tools.js";
import { CHAT_ERROR, streamChatTurn } from "../agent/chat_stream.js";
import { isCliAgentModel, streamCliStep } from "../agent/cli_agent_step.js";
import {
  createEmptySession,
  createSessionId,
  deleteSessionFromList,
  loadStoredSessions,
  renameSessionInList,
  saveStoredSessions,
  upsertSession,
} from "../agent/session_history.js";
import { createUnmountGuard } from "./agent-panel/unmount_guard.js";
import { restoreDraft } from "./agent-panel/draft_recovery.js";
import { readComposerDraft, saveComposerDraft } from "./agent-panel/composer_draft.js";
import { composerKeyAction } from "./agent-panel/composer_keyboard.js";
import { isComposingEvent } from "../../shared/ime.js";
import { findRetryTarget, historyBeforeRetry, promptEditState } from "../agent/retry_target.js";
import { CLI_MODEL_GROUPS, getModelDisplayLabel, getModelDisplayParts } from "./agent-panel/model_catalog.js";
import { useModelGroups } from "./agent-panel/use_model_groups.js";
import { useUserStore } from "../store/user_store.js";
import { PROVIDER_ID } from "../../shared/providers.js";
import {
  VOO_CLOUD_DEFAULT_AGENT_MODEL,
  vooCloudDefaultAgentModel,
} from "./onboarding/account_defaults.js";
import {
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
  hasLightweightVooCloud,
} from "./onboarding/onboarding_state.js";
import { matchesSelectionEditor, useSelectionContext } from "./agent-panel/use_selection_context.js";
import { contextLabel, promptWithSelection } from "./agent-panel/selection_context.js";
import { getDiscoveredModels } from "./agent-panel/model_discovery.js";
import { getCodexReasoningSettings, setStoredCodexReasoningEffort } from "../../shared/codex-reasoning.js";
import { useReasoningEffort } from "./agent-panel/use_reasoning_effort.js";
import { useSessionRename } from "./agent-panel/use_session_rename.js";
import { useActiveDesignBot } from "./agent-panel/use_active_design_bot.js";
import { getModelForBot, setModelForBot } from "../agent/agent-model-selection.js";
import { formatDesignBotPrompt } from "../../shared/agent_persona.js";
import {
  clearAgentCursor,
  clearAgentFocusNode,
  computeInitialAgentCursorPoint,
  setAgentCursor,
  setAgentFocusNode,
  updateAgentCursorStatus,
} from "../editor/chrome-agent-feedback.js";
import { workspaceStorage, guessCategory } from "../../services/workspace_storage.js";
import { addRecentFile, getRecentFiles } from "../store/recent_files.js";
import { buildProjectVooFile } from "../store/project_io.js";
import { encodeVooBinary } from "../store/voo_binary.js";

// A model switch during a run: after this much silence the run is treated as
// stalled and is aborted + re-sent on the new model; a live run just gets a note.
const envModelSwitchStallMs = Number(import.meta.env?.VITE_MODEL_SWITCH_STALL_MS);
const MODEL_SWITCH_STALL_MS =
  Number.isFinite(envModelSwitchStallMs) && envModelSwitchStallMs > 0 ? envModelSwitchStallMs : 30000;
export { CLI_MODEL_GROUPS, getModelDisplayLabel, getModelDisplayParts };

async function persistGenerationIfHasLayers(generationIntent) {
  const store = useDesignStore.getState();
  if (store.filePath) return;
  const editor = typeof window !== "undefined" ? window.__vooEditor : null;
  const currentDoc = editor?.getDocument?.() ?? editor?.getDoc?.() ?? store.nodes?.[0]?.data?.editorDoc;
  const nodes = currentDoc?.nodes ?? [];
  const hasLayers = nodes.length > 1 || (nodes.length === 1 && (!nodes[0]?.isCanvasRoot && (!nodes[0]?.isFrame || (nodes[0]?.children?.length ?? 0) > 0)));
  if (!hasLayers) return;
  try {
    const baseLabel = generationIntent?.label || store.fileName?.replace(/\.voo$/i, "") || "Design 1";
    const baseName = baseLabel.replace(/\s+/gu, "").replace(/\.voo$/i, "") || "Design";
    let existingNames = new Set();
    try {
      const [scanned, recents] = await Promise.all([workspaceStorage.scanFiles().catch(() => []), Promise.resolve(getRecentFiles())]);
      existingNames = new Set([...scanned, ...recents].map((f) => f.name));
    } catch {}
    let uniqueName = `${baseName}.voo`, counter = 1;
    while (existingNames.has(uniqueName)) uniqueName = `${baseName}${++counter}.voo`;
    const category = generationIntent?.category || guessCategory(uniqueName);
    const enginesMap = new Map();
    if (editor && store.editingNodeId) enginesMap.set(store.editingNodeId, { engine: editor, ready: true });
    const { vooFile, primaryPreview } = await buildProjectVooFile({ store, enginesRef: { current: enginesMap } });
    const bytes = encodeVooBinary(vooFile);
    const saved = await workspaceStorage.writeFileBytes(uniqueName, bytes, { category });
    const savedPath = saved?.path || null, savedName = saved?.name || uniqueName;
    store.setFilePath?.(savedPath); store.setFileName?.(savedName); store.setIsDirty?.(false);
    addRecentFile({ name: savedName, path: savedPath, category, preview: primaryPreview, isDraft: false });
  } catch (persistErr) {
    console.warn("[VOO] Failed to persist generated project:", persistErr);
  }
}

/** Chat panel beside the editor frame: text in, canvas changes out, saved history. */
export default function CanvasAgentPanel({ onClose }) {
  const { t, locale } = useI18n();
  const [activeBot, selectBot] = useActiveDesignBot();
  const [botMenuOpen, setBotMenuOpen] = useState(false);
  const [sessions, setSessions] = useState(() => loadStoredSessions());
  // Bootstrap once without an effect that calls changing session handlers.
  const initialSessionRef = useRef(null);
  if (!initialSessionRef.current) initialSessionRef.current = sessions[0] ?? createEmptySession();
  const [activeId, setActiveId] = useState(initialSessionRef.current.id);
  const [transcript, setTranscript] = useState(() => initialSessionRef.current.messages ?? []);
  const [input, setInput] = useState("");
  const persistInput = (value) => {
    setInput(value);
    saveComposerDraft(activeBot.id, value);
  };
  useEffect(() => {
    setInput(readComposerDraft(activeBot.id));
  }, [activeBot.id]);
  const [streamingText, setStreamingText] = useState("");
  const [pipelineProgress, setPipelineProgress] = useState(null);
  const [directions, setDirections] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const directionChoice = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [configError, setConfigError] = useState(false);
  const [creditsError, setCreditsError] = useState(false);
  /** Machine code of the last failure, for the guest hint under the message. */
  const [errorCode, setErrorCode] = useState(null);
  const creditsBalance = useUserStore((state) => state.creditsBalance);
  const [staleNotice, setStaleNotice] = useState(null);
  const [cancelled, setCancelled] = useState(false);
  const [lastRequest, setLastRequest] = useState(null);
  // A run stuck on an unreachable model queue: Retry aborts it and re-sends
  // the same request as soon as the abort settles.
  const pendingQueueRetryRef = useRef(null);
  // Model switched while a request looked stalled: abort it, then re-send the
  // same request on the new model once the abort settles.
  const pendingModelRetryRef = useRef(null);
  const lastAgentActivityRef = useRef(0);
  // The kept partial reply and whether the next run continues it.
  const partialReplyRef = useRef(null);
  const continuingRef = useRef(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState(
    () => getModelForBot(activeBot.id) || DEFAULT_AGENT_MODEL,
  );
  // The engine can run a smaller model than the one requested; label that one
  // and gate image input on what actually runs.
  const localRuntime = useRunningLocalModel(selectedModel, { busy });
  const runningLocalModelId = localRuntime.modelId;
  const activeModelId = runningLocalModelId || selectedModel;
  const imageInput = localImageInputState(activeModelId);
  const references = usePromptAttachments(t, { canAttachImages: imageInput.supported });
  const { attachments, clearAttachments } = references;
  const isVooCloudSignedIn = useUserStore((state) => Boolean(state.user?.isLoggedIn));
  const modelGroups = useModelGroups();
  // The VOO Cloud catalog decides whether the preferred text model is really
  // offered; without it the existing default stays and is shown as-is.
  const cloudAgentModel = vooCloudDefaultAgentModel(
    modelGroups
      .filter((group) => group.cliId === PROVIDER_ID.CREDITS)
      .flatMap((group) => group.models.map((model) => model.id)),
  );
  useEffect(() => {
    const sync = () => setSelectedModel(getModelForBot(activeBot.id) || DEFAULT_AGENT_MODEL);
    sync();
    const offModel = onSettingChange(AGENT_SETTING.MODEL, sync);
    const offByBot = onSettingChange(AGENT_SETTING.MODEL_BY_BOT, sync);
    return () => {
      offModel();
      offByBot();
    };
  }, [activeBot.id]);
  useEffect(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const hosted =
      origin === "https://voo.run" || origin === "https://www.voo.run";
    const current = String(selectedModel || "");
    const unsetOrPreviousDefault =
      !current ||
      current === DEFAULT_AGENT_MODEL ||
      current === VOO_CLOUD_DEFAULT_AGENT_MODEL ||
      current === `${PROVIDER_ID.CREDITS}::deepseek-flash`;
    if (
      hosted &&
      unsetOrPreviousDefault &&
      current !== cloudAgentModel
    ) {
      void setModelForBot(activeBot.id, cloudAgentModel);
      setSelectedModel(cloudAgentModel);
      return;
    }
    if (!isVooCloudSignedIn) return;
    const inLightweightVooCloud =
      getSetting(ONBOARDING_MODE_KEY, null) === ONBOARDING_MODE.LIGHTWEIGHT &&
      hasLightweightVooCloud(getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, null));
    const hasOnlyVooCloud =
      modelGroups.length > 0 &&
      modelGroups.every((group) => group.cliId === PROVIDER_ID.CREDITS);
    if (
      (inLightweightVooCloud || hasOnlyVooCloud) &&
      !current
    ) {
      void setModelForBot(activeBot.id, cloudAgentModel);
      setSelectedModel(cloudAgentModel);
    }
  }, [activeBot.id, cloudAgentModel, isVooCloudSignedIn, modelGroups, selectedModel]);
  useEffect(() => {
    const onStaleDocument = (event) => setStaleNotice(event.detail ?? {});
    window.addEventListener("voo:agent-stale-document", onStaleDocument);
    return () => window.removeEventListener("voo:agent-stale-document", onStaleDocument);
  }, []);
  useEffect(() => {
    if (!staleNotice) return undefined;
    const timer = window.setTimeout(() => setStaleNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [staleNotice]);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [activeContext, setActiveContext] = useSelectionContext();
  const turnRef = useRef(null);
  // StrictMode runs effect cleanups once on a simulated unmount in development;
  // the guard makes sure only a real unmount aborts the in-flight turn.
  const unmountGuardRef = useRef(null);
  if (!unmountGuardRef.current) {
    unmountGuardRef.current = createUnmountGuard(() => {
      turnRef.current?.abort();
      directionChoice.current?.("auto");
      useDesignStore.setState({ agentGenerating: false });
    });
  }
  useEffect(() => {
    unmountGuardRef.current.mount();
    return () => unmountGuardRef.current.unmount();
  }, []);
  const historyRef = useRef(initialSessionRef.current.history ?? []);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const sessionRename = useSessionRename(sessionsRef, setSessions, () => Boolean(turnRef.current));
  const transcriptRef = useRef([]);
  transcriptRef.current = transcript;
  // Latest streamed text, so Stop can keep what already arrived.
  const streamingTextRef = useRef("");
  const persist = (session) => {
    const existing = sessionsRef.current.find((entry) => entry.id === session.id);
    const next = upsertSession(sessionsRef.current, {
      ...session,
      title: existing?.title ?? session.title ?? "",
    });
    sessionsRef.current = next;
    setSessions(next);
    saveStoredSessions(next);
  };
  const openSession = (session) => {
    if (turnRef.current) return;
    clearAttachments();
    setCancelled(false);
    setLastRequest(null);
    setActiveId(session.id);
    setTranscript(session.messages ?? []);
    historyRef.current = session.history ?? [];
    setError(null);
    setHistoryOpen(false);
    setModelMenuOpen(false);
    setBotMenuOpen(false);
  };
  const startNewSession = () => {
    if (turnRef.current) return;
    clearAttachments();
    const session = createEmptySession();
    setCancelled(false);
    setLastRequest(null);
    setActiveId(session.id);
    setTranscript([]);
    historyRef.current = [];
    setError(null);
    setHistoryOpen(false);
    setModelMenuOpen(false);
    setBotMenuOpen(false);
  };
  const handleSelectModel = (modelId) => {
    void setModelForBot(activeBot.id, modelId);
    setSelectedModel(modelId);
    setModelMenuOpen(false);
    if (!turnRef.current) return;
    // A stalled request must not keep the old model's spinner (or its late
    // reply) alive next to the new one: abort it and resend on the new model.
    const idleMs = Date.now() - (lastAgentActivityRef.current || Date.now());
    if (idleMs >= MODEL_SWITCH_STALL_MS) {
      pendingModelRetryRef.current = lastRequest;
      turnRef.current.abort();
      return;
    }
    // A live run keeps going; the switch applies to the next message.
    setTranscript((prev) => [
      ...prev,
      { kind: "text", role: "assistant", content: t("agent.panel.modelSwitchQueued", { model: getModelDisplayLabel(modelId) }) },
    ]);
  };
  const handleSelectBot = (botId) => {
    selectBot(botId);
    setBotMenuOpen(false);
  };
  const removeSession = (sessionId) => {
    if (turnRef.current) return;
    const next = deleteSessionFromList(sessionsRef.current, sessionId);
    sessionsRef.current = next;
    setSessions(next);
    saveStoredSessions(next);
    if (sessionId === activeId) {
      const wasHistoryOpen = historyOpen;
      if (next[0]) openSession(next[0]);
      else startNewSession();
      // Keep managing conversations after deleting the open one.
      if (wasHistoryOpen) setHistoryOpen(true);
    }
  };
  useEffect(() => {
    const onProgress = (event) => {
      const statusLine = event.detail?.statusLine;
      if (!statusLine) return;
      setTranscript((prev) => {
        let target = -1;
        for (let index = prev.length - 1; index >= 0; index -= 1) {
          const item = prev[index];
          if (
            item.kind === "tool" &&
            item.call?.name === "generate_image_web" &&
            item.call.status === "in_progress"
          ) {
            target = index;
            break;
          }
        }
        if (target === -1) return prev;
        return prev.map((item, index) =>
          index === target ? { ...item, call: { ...item.call, statusLine } } : item,
        );
      });
    };
    window.addEventListener("voo:web-image-progress", onProgress);
    return () => window.removeEventListener("voo:web-image-progress", onProgress);
  }, []);
  const updateToolItem = (event) => {
    setTranscript((prev) => {
      const index = prev.findIndex((item) => item.kind === "tool" && item.call.id === event.id);
      const call = { ...event };
      if (index === -1) return [...prev, { kind: "tool", call, botId: activeBot.id }];
      return prev.map((item, i) => (i === index ? { ...item, botId: item.botId ?? activeBot.id, call: { ...item.call, ...call } } : item));
    });
  };
  const send = useCallback(
    async (overrideText, contextAttachment, recoveryRequest, generationIntent, imageAttachments, retry = null) => {
      const targetContext = contextAttachment !== undefined ? contextAttachment : activeContext;
      const images = generationIntent?.attachments ?? imageAttachments ?? (overrideText === undefined ? attachments : []);
      const text = (overrideText ?? input).trim() || (images.length ? t("welcome.prompt.recreatePrompt") : "");
      if (!text || busy || turnRef.current || (overrideText === undefined && references.isReading)) return;
      let model = generationIntent?.modelId || selectedModel || getModelForBot(activeBot.id);
      if (
        isVooCloudSignedIn &&
        isCliAgentModel(model) &&
        getSetting(ONBOARDING_MODE_KEY, null) === ONBOARDING_MODE.LIGHTWEIGHT &&
        hasLightweightVooCloud(getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, null))
      ) {
        model = cloudAgentModel;
        void setModelForBot(activeBot.id, model);
        setSelectedModel(model);
      }
      if (generationIntent?.modelId && generationIntent.modelId !== selectedModel) {
        void setModelForBot(activeBot.id, generationIntent.modelId);
        setSelectedModel(generationIntent.modelId);
      }
      const controller = new AbortController();
      if (!continuingRef.current) partialReplyRef.current = null;
      let succeeded = false;
      const presenceOwner = Symbol("agent-turn");
      turnRef.current = controller;
      useDesignStore.setState({ agentGenerating: true });
      const liveEditor = typeof window !== "undefined" ? resolveToolEditor() : null;
      if (liveEditor) {
        const wa = targetContext?.workArea;
        const hasWorkRect =
          wa &&
          Number.isFinite(wa.x) &&
          Number.isFinite(wa.y) &&
          Number.isFinite(wa.width) &&
          wa.width > 0 &&
          Number.isFinite(wa.height) &&
          wa.height > 0;
        const startPoint = hasWorkRect
          ? { x: wa.x + wa.width / 2, y: wa.y + Math.min(wa.height / 2, 48) }
          : wa && Number.isFinite(wa.x) && Number.isFinite(wa.y)
            ? { x: wa.x, y: wa.y }
            : computeInitialAgentCursorPoint(liveEditor);
        if (hasWorkRect) {
          setAgentFocusNode({
            x: wa.x,
            y: wa.y,
            width: wa.width,
            height: wa.height,
            bot: activeBot,
            status: t("agent.canvas.thinking"),
            editor: liveEditor,
            owner: presenceOwner,
            durationMs: 30000,
          });
        }
        setAgentCursor({
          x: startPoint.x,
          y: startPoint.y,
          bot: activeBot,
          status: t("agent.canvas.thinking"),
          mood: "thinking",
          editor: liveEditor,
          owner: presenceOwner,
          durationMs: 30000,
          travelMs: wa ? 140 : 360,
        });
      }
      if (!retry) persistInput("");
      if (overrideText === undefined) clearAttachments();
      setError(null); setErrorCode(null); setConfigError(false); setCreditsError(false); setCancelled(false);
      setLastRequest(recoveryRequest ?? { text, context: targetContext, generation: generationIntent ?? null, attachments: images });
      lastAgentActivityRef.current = Date.now();
      streamingTextRef.current = "";
      setBusy(true); setStreamingText(""); setCandidates([]);
      const variantCount = Math.max(1, Math.min(3, Number(generationIntent?.candidates) || 1));
      const sessionId = activeId ?? createSessionId();
      setActiveId(sessionId);
      const userItem = {
        kind: "text", role: "user", content: text,
        contextBadge: generationIntent ? { label: generationBadgeText(generationIntent), modelId: model } : (targetContext ? `@${contextLabel(targetContext, t)}` : undefined),
      };
      if (!retry) setTranscript((prev) => [...prev, userItem]);
      try {
        // Freeze the sending editor, page and selection before provider discovery
        // yields. A discarded target payload must never become a free-form edit.
        if (!generationIntent && !matchesSelectionEditor(targetContext, liveEditor)) {
          throw new DOMException('Agent selection belongs to a replaced editor', 'AbortError');
        }
        const turnGuard = createTurnGuard(liveEditor, generationIntent ? null : targetContext);
        turnGuard.assertCurrent();
        const referenceNote = referenceImageContext(images);
        let promptWithContext = generationIntent ? `${generationContextText(generationIntent)}\n${text}` : promptWithSelection(text, targetContext);
        if (turnGuard.scoped && promptWithContext === promptWithSelection(text, { workArea: targetContext.workArea })) {
          throw new DOMException('Agent target snapshot is unavailable', 'AbortError');
        }
        if (referenceNote) promptWithContext += `\n${referenceNote}`;
        controller.signal.throwIfAborted();
        const provider = await abortable(() => resolveAgentProvider(model), controller.signal);
        if (model?.startsWith("codex:")) {
          const { reasoningEffort } = getCodexReasoningSettings(model, getDiscoveredModels("codex") ?? []);
          if (reasoningEffort) provider.config = { ...provider.config, reasoningEffort };
        }
        const external = await abortable(() => externalMcpTools(), controller.signal);
        controller.signal.throwIfAborted();
        const reply = await runAgentTurn({
          signal: controller.signal, ...provider,
          editor: liveEditor,
          turnGuard,
          maxSteps: Number(getSetting(AGENT_SETTING.MAX_STEPS)) || AGENT_DEFAULTS.maxSteps,
          styleNote: getSetting(AGENT_SETTING.STYLE_NOTE) ?? AGENT_DEFAULTS.styleNote,
          personaPrompt: formatDesignBotPrompt(activeBot, locale, t),
          styleId: generationIntent?.styleId ?? null,
          sceneKind: generationIntent?.kind ?? null,
          designSystem: generationIntent?.designSystemContract ?? null,
          frame: generationIntent?.frame ?? null,
          visualReferences: images?.filter((attachment) => attachment?.kind === "image" && attachment.dataUrl)
            .map((attachment) => ({ name: attachment.name, dataUrl: attachment.dataUrl })) ?? [],
          variantCount,
          onVariant: (variant) => setCandidates((current) => [...current, variant]),
          history: historyRef.current,
          userText: promptWithContext,
          tools: [...CANVAS_TOOL_SCHEMAS, ...external.tools],
          executeTool: (name, args, context) => name.startsWith("mcp__") ? external.execute(name, args, context) : executeCanvasTool(name, args, context),
          onText: (text) => {
            lastAgentActivityRef.current = Date.now();
            streamingTextRef.current = text;
            if (!controller.signal.aborted) setStreamingText(text);
          },
          onProgress: (progress) => {
            setPipelineProgress(progress);
            if (!controller.signal.aborted && progress?.stage && progress?.status === "in_progress") {
              const stageKey = `agent.authoring.${progress.stage}`;
              const label = t(stageKey);
              updateAgentCursorStatus(label === stageKey ? t("agent.canvas.working") : label, {
                mood: progress.stage === "generation" || progress.stage === "repair" || progress.stage === "images" ? "working" : "thinking",
                bot: activeBot,
                owner: presenceOwner,
                durationMs: 30000,
              });
            }
          },
          chooseDirection: variantCount > 1
            ? (choices, { variantIndex = 0 } = {}) => Promise.resolve(choices[variantIndex % choices.length]?.id ?? "auto")
            : (choices, { signal } = {}) => new Promise((resolve, reject) => {
                setDirections(choices);
                const finish = choice => { clearTimeout(timer); signal?.removeEventListener('abort', abort); directionChoice.current = null; setDirections([]); resolve(choice); };
                const abort = () => { clearTimeout(timer); directionChoice.current = null; setDirections([]); reject(new DOMException('Aborted', 'AbortError')); };
                const timer = setTimeout(() => finish('auto'), 15000);
                directionChoice.current = finish;
                signal?.addEventListener('abort', abort, { once: true });
                if (signal?.aborted) abort();
              }),
          onToolEvent: (event) => {
            lastAgentActivityRef.current = Date.now();
            updateToolItem(event);
          },
        });
        controller.signal.throwIfAborted();
        if (generationIntent) await persistGenerationIfHasLayers(generationIntent);
        let messages;
        if (continuingRef.current && partialReplyRef.current) {
          // Continue: append to the stopped reply instead of starting a new
          // one, and keep the conversation history on that same turn.
          const { id, content } = partialReplyRef.current;
          const merged = `${content}\n\n${reply}`.trim();
          messages = transcriptRef.current.map((item) => (item.id === id ? { ...item, content: merged, continued: true, partial: false } : item));
          historyRef.current = [...historyRef.current.slice(0, -1), { role: "assistant", content: merged }];
          continuingRef.current = false;
          partialReplyRef.current = null;
        } else {
          const replyItem = { kind: "text", role: "assistant", content: reply, botId: activeBot.id };
          historyRef.current = [
            ...historyRef.current,
            { role: "user", content: promptWithContext },
            { role: "assistant", content: reply },
          ];
          messages = [...transcriptRef.current, replyItem];
        }
        setTranscript(messages);
        persist({
          id: sessionId,
          messages,
          history: historyRef.current,
          createdAt: Date.now(),
        });
        succeeded = true;
      } catch (caught) {
        if (generationIntent) await persistGenerationIfHasLayers(generationIntent);
        if (controller.signal.aborted) {
          // Stop is not undo: whatever streamed so far stays in the conversation
          // as a partial assistant reply.
          const streamed = streamingTextRef.current.trim();
          if (streamed) {
            const existing = continuingRef.current ? partialReplyRef.current : null;
            const merged = existing ? `${existing.content}\n\n${streamed}` : streamed;
            const partialItem = { id: existing?.id ?? `partial_${Date.now()}`, kind: "text", role: "assistant", content: merged, botId: activeBot.id, partial: true };
            partialReplyRef.current = { id: partialItem.id, content: merged };
            if (existing) {
              historyRef.current = [...historyRef.current.slice(0, -1), { role: "assistant", content: merged }];
            } else {
              historyRef.current = [
                ...historyRef.current,
                { role: "user", content: text },
                { role: "assistant", content: merged },
              ];
            }
            const messages = existing
              ? transcriptRef.current.map((item) => (item.id === existing.id ? partialItem : item))
              : [...transcriptRef.current, partialItem];
            setTranscript(messages);
            persist({ id: sessionId, messages, history: historyRef.current, createdAt: Date.now() });
          }
          continuingRef.current = false;
        }
        if (!controller.signal.aborted) {
          const code = caught?.code ?? caught?.message;
          // Keep the hint on the same code the banner resolves to: a raw
          // `agentHttpError: 429` is already shown as a quota failure.
          const hintCode = resolvedErrorCode({ code, message: caught?.message });
          setErrorCode(typeof hintCode === "string" ? hintCode : null);
          const isInsufficientCredits =
            code === "insufficientCredits" ||
            caught?.status === 402 ||
            String(caught?.message || "").includes("insufficientCredits");
          const wantsConfig =
            !isInsufficientCredits &&
            (code === CHAT_ERROR.NOT_CONFIGURED ||
              code === "agentNotConfigured" ||
              code === "notSignedIn" ||
              code === "agent.connection.desktopOnly");
          setConfigError(wantsConfig);
          setCreditsError(isInsufficientCredits);
          if (isInsufficientCredits) {
            const hasAmounts =
              typeof caught?.balance === "number" &&
              typeof caught?.required === "number";
            setError(
              hasAmounts
                ? t("agent.error.insufficientCreditsAmounts", {
                    balance: caught.balance,
                    required: caught.required,
                  })
                : t("agent.error.insufficientCredits"),
            );
          } else {
            const retrySeconds = Math.ceil((caught?.retryAfterMs ?? 0) / 1000);
            const baseText =
              code === CHAT_ERROR.NOT_CONFIGURED
                ? t("agent.panel.notConfigured")
                : errorText({ code, message: caught?.message });
            // Surface the server's Retry-After so the wait is not a guess.
            setError(
              retrySeconds > 0
                ? `${baseText} · ${t("agent.error.retryAfter", { seconds: retrySeconds })}`
                : baseText,
            );
          }
          if (!useDesignStore.getState().agentPanelOpen) {
            useDesignStore.getState().setAgentPanelOpen(true);
          }
        }
      } finally {
        turnRef.current = null;
        if (!succeeded && retry) {
          // Put the previous prompt, answer and conversation history back.
          historyRef.current = retry.history;
          setTranscript((prev) => {
            const base = prev.slice(0, (retry.userIndex ?? prev.length - 1) + 1);
            if (retry.restoreUser && base.length) base[base.length - 1] = retry.restoreUser;
            return [...base, ...retry.tail];
          });
        }
        // Every failure path keeps the user's draft; a success does not.
        if (!succeeded && !controller.signal.aborted && overrideText === undefined) {
          setInput((current) => {
            const next = restoreDraft(current, text);
            saveComposerDraft(activeBot.id, next);
            return next;
          });
        }
        if (controller.signal.aborted) {
          clearAgentCursor();
          clearAgentFocusNode();
        } else {
          clearAgentCursor(presenceOwner);
          clearAgentFocusNode(presenceOwner);
        }
        useDesignStore.setState({ agentGenerating: false });
        if (controller.signal.aborted) {
          setCancelled(true);
          setTranscript((items) => items.map((item) => item.call?.status === "in_progress"
            ? { ...item, call: { ...item.call, status: "cancelled", statusLine: t("node.generate.cancelled") } }
            : item));
        }
        setStreamingText("");
        setBusy(false);
        setPipelineProgress(null);
        setDirections([]);
      }
    },
    [busy, input, activeId, activeContext, selectedModel, activeBot, locale, t, attachments, clearAttachments, references.isReading, cloudAgentModel],
  );
  const continuePartial = useCallback(() => {
    if (!partialReplyRef.current || !lastRequest) return false;
    continuingRef.current = true;
    // The switch may have happened after the stopped request: the generation
    // intent still carries the old model id, so pin the current one.
    const generation = lastRequest.generation
      ? { ...lastRequest.generation, modelId: selectedModel || getSetting(AGENT_SETTING.MODEL) }
      : undefined;
    send(t("agent.panel.continuePrompt"), lastRequest.context, lastRequest, generation, lastRequest.attachments);
    return true;
  }, [lastRequest, selectedModel, send, t]);
  const resumeLast = useCallback(() => {
    if (continuePartial()) return;
    if (!lastRequest) return;
    send(`${lastRequest.text}\n\n${t("agent.panel.resumePrompt")}`, lastRequest.context, lastRequest, lastRequest.generation, lastRequest.attachments);
  }, [continuePartial, lastRequest, send, t]);
  const retryStuckQueue = useCallback(() => {
    if (!lastRequest) return;
    pendingQueueRetryRef.current = lastRequest;
    turnRef.current?.abort();
  }, [lastRequest]);
  useEffect(() => {
    if (busy) return;
    const request = pendingQueueRetryRef.current;
    if (!request) return;
    pendingQueueRetryRef.current = null;
    send(request.text, request.context, undefined, request.generation, request.attachments);
  }, [busy, send]);
  useEffect(() => {
    if (busy) return;
    const request = pendingModelRetryRef.current;
    if (!request) return;
    pendingModelRetryRef.current = null;
    send(request.text, request.context, undefined, request.generation, request.attachments);
  }, [busy, send]);
  const retryLastReply = useCallback(async () => {
    if (busy || turnRef.current) return;
    const target = findRetryTarget(transcriptRef.current);
    if (!target) return;
    const truncated = transcriptRef.current.slice(0, target.userIndex + 1);
    transcriptRef.current = truncated;
    setTranscript(truncated);
    const history = historyRef.current;
    historyRef.current = historyBeforeRetry(history);
    await send(target.prompt, undefined, undefined, undefined, undefined, { tail: target.tail, history, userIndex: target.userIndex });
  }, [busy, send]);
  const editLastPrompt = useCallback(async (text) => {
    if (busy || turnRef.current) return false;
    const state = promptEditState(transcriptRef.current, text);
    if (!state) return false;
    transcriptRef.current = state.edited;
    setTranscript(state.edited);
    const history = historyRef.current;
    historyRef.current = historyBeforeRetry(history);
    await send(state.text, undefined, undefined, undefined, undefined, {
      tail: state.target.tail,
      history,
      userIndex: state.target.userIndex,
      restoreUser: state.restoreUser,
    });
    return true;
  }, [busy, send]);
  const keepCandidate = useCallback(async (candidate) => {
    const others = candidates
      .map((item) => item.frameId)
      .filter((frameId) => frameId && frameId !== candidate.frameId);
    try {
      if (others.length) await executeCanvasTool("delete_layers", { layerIds: others }, {});
      setTranscript((prev) => [
        ...prev,
        { kind: "text", role: "assistant", content: t("agent.panel.variantKept", { n: candidate.index + 1 }), botId: activeBot.id },
      ]);
    } catch (caught) {
      setError(errorText({ code: caught?.code ?? caught?.message, message: caught?.message }));
    } finally {
      setCandidates([]);
    }
  }, [candidates, t]);
  useEffect(() => {
    const consume = () => {
      if (busy) return;
      consumePendingGeneration(useDesignStore, (generation) => {
        setActiveContext(null);
        send(generation.prompt, null, undefined, generation);
      });
      consumePendingAgentIntent(useDesignStore, (prompt, context, intentAttachments) => {
        if (context) setActiveContext(context);
        send(prompt, context, undefined, undefined, intentAttachments);
      });
    };
    const unsubscribe = useDesignStore.subscribe(consume);
    consume();
    return unsubscribe;
  }, [busy, send]);
  // Listen for Pen-style contextual island prompts and panel open events
  useEffect(() => {
    const handleAgentPrompt = (event) => {
      const { prompt, context, attachments: eventAttachments } = event.detail || {};
      if (context) setActiveContext(context);
      if (prompt && prompt.trim()) send(prompt, context, undefined, undefined, eventAttachments);
    };
    const handleOpenPanel = (event) => {
      const { context } = event.detail || {};
      if (context) setActiveContext(context);
    };
    window.addEventListener("voo:agent-prompt", handleAgentPrompt);
    window.addEventListener("voo:open-agent-panel", handleOpenPanel);
    return () => {
      window.removeEventListener("voo:agent-prompt", handleAgentPrompt);
      window.removeEventListener("voo:open-agent-panel", handleOpenPanel);
    };
  }, [send]);
  const onSubmit = (event) => { event.preventDefault(); send(); };
  const onKeyDown = (event) => {
    const action = composerKeyAction({
      key: event.key,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      // The shared helper also honours the keyCode 229 that some Windows
      // IMEs report instead of isComposing.
      isComposing: isComposingEvent(event),
      busy,
    });
    if (action === "send") {
      event.preventDefault();
      send();
    }
  };
  const isEmpty = transcript.length === 0 && !busy;
  const activeTitle = sessions.find((session) => session.id === activeId)?.title;
  const currentModel = selectedModel || getModelForBot(activeBot.id);
  const { reasoningEfforts, reasoningEffort, selectReasoningEffort } = useReasoningEffort(currentModel, modelGroups);
  return <AgentPanelView {...{
    t, activeTitle, activeBot, botMenuOpen, setBotMenuOpen, handleSelectBot,
    historyOpen, setHistoryOpen, setModelMenuOpen,
    startNewSession, onClose, modelMenuOpen, modelGroups, currentModel,
    shownModelId: activeModelId,
    imageInputSupported: imageInput.supported,
    imageInputMessage: imageInput.supported ? "" : t(imageInput.messageKey),
    localModelLoading: isLocalModelLoading({
      busy,
      modelId: activeModelId,
      loadedModelId: localRuntime.loadedModelId,
    }),
    localModelName: getModelDisplayParts(activeModelId).modelName,
    handleSelectModel, sessions, activeId, openSession, removeSession,
    renamingSessionId: sessionRename.sessionId, renameDraft: sessionRename.draft,
    setRenameDraft: sessionRename.setDraft, setRenamingSessionId: sessionRename.setSessionId,
    renameSession: sessionRename.rename,
    reasoningEfforts, reasoningEffort, onSelectReasoningEffort: selectReasoningEffort,
    isEmpty, setInput: persistInput, transcript, directions, directionChoice, busy,
    pipelineProgress, streamingText, candidates, keepCandidate,
    activeContext, setActiveContext, cancelled, lastRequest, send,
    error, errorCode, configError, creditsError, staleNotice,
    signedIn: isVooCloudSignedIn,
    creditsBalance,
    onDismissStaleNotice: () => setStaleNotice(null),
    onSubmit, input, onKeyDown, turnRef, references,
    onRetryStuck: retryStuckQueue, onResume: resumeLast, canResume: transcript.some((item) => item.partial),
    onCancelTurn: () => turnRef.current?.abort(),
    onRetryLastReply: retryLastReply,
    onEditLastPrompt: editLastPrompt,
  }} />;
}
CanvasAgentPanel.propTypes = { onClose: PropTypes.func };
