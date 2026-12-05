import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { ArrowUp, Check, Plus } from "lucide-react";
import {
  getDesignBots,
  setActiveDesignBot,
} from "../../../shared/agent_persona.js";
import { useI18n } from "../../use_i18n.js";
import {
  computeInitialAgentCursorPoint,
  setAgentCursor,
} from "../../editor/chrome-agent-feedback.js";
import { dispatchToAgent } from "../dispatch_to_agent.js";
import { extractNodeContext } from "../editor_contextual_ai_input.jsx";
import DesignBotAvatar from "./design_bot_avatar.jsx";
import { useDockDesignBots } from "./use_active_design_bot.js";

/** Compute a doc-space launch point near the bottom-right corner of the viewport. */
function computeDockLaunchPoint(editor, targetPoint) {
  try {
    const vp = editor?.getViewport?.();
    const canvas = editor?.canvas || editor?.getCanvas?.();
    const w = canvas?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 1200);
    const h = canvas?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 800);
    if (vp && Number.isFinite(vp.zoom) && vp.zoom > 0) {
      return {
        x: (w - 48 - (vp.panX || 0)) / vp.zoom,
        y: (h - 48 - (vp.panY || 0)) / vp.zoom,
      };
    }
  } catch {
    // fallback below
  }
  return { x: targetPoint.x + 260, y: targetPoint.y + 220 };
}

/**
 * Playful bottom-right Design Bot squad dock.
 * - Click (or hover) any Bot to type a prompt directly above it.
 * - Submitting launches the Bot out of the bottom-right corner onto the canvas
 *   as a cursor pointer + Bot icon without popping open the side panel.
 * - Once drawing finishes, the Bot returns to the bottom-right corner.
 */
export default function DesignBotDock({
  activeBot,
  agentGenerating = false,
  onOpenPanel,
  initialHoveredBotId = null,
}) {
  const { t } = useI18n();
  const [dockBots, toggleDockBot] = useDockDesignBots();
  const [hoveredBotId, setHoveredBotId] = useState(initialHoveredBotId);
  const [pinnedPromptBotId, setPinnedPromptBotId] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const [returnedBotId, setReturnedBotId] = useState(null);
  const prevGeneratingRef = useRef(agentGenerating);
  const leaveTimerRef = useRef(null);
  const dockRef = useRef(null);
  const inputRef = useRef(null);

  const allBots = getDesignBots("menu");
  const pinnedIds = new Set(dockBots.map((b) => b.id));
  const promptBotId = pinnedPromptBotId ?? hoveredBotId;
  const promptBot = dockBots.find((b) => b.id === promptBotId) ?? null;

  const cancelLeaveTimer = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const scheduleCloseHover = () => {
    cancelLeaveTimer();
    if (pinnedPromptBotId || inputFocused || draft.trim()) return;
    leaveTimerRef.current = setTimeout(() => {
      setHoveredBotId(null);
    }, 180);
  };

  useEffect(() => () => cancelLeaveTimer(), []);

  // Celebrate briefly when the Bot returns from drawing on the canvas
  useEffect(() => {
    const wasGenerating = prevGeneratingRef.current;
    prevGeneratingRef.current = agentGenerating;
    if (wasGenerating && !agentGenerating && activeBot?.id) {
      setReturnedBotId(activeBot.id);
      const timer = setTimeout(() => setReturnedBotId(null), 2200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [agentGenerating, activeBot?.id]);

  // Focus input when user clicks a Bot to open its prompt pill
  useEffect(() => {
    if (pinnedPromptBotId) {
      inputRef.current?.focus();
    }
  }, [pinnedPromptBotId]);

  useEffect(() => {
    if (!promptBotId && !pickerOpen) return undefined;
    const onPointerDown = (event) => {
      if (dockRef.current?.contains(event.target)) return;
      setPickerOpen(false);
      setHoveredBotId(null);
      setPinnedPromptBotId(null);
      setInputFocused(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setPickerOpen(false);
      setHoveredBotId(null);
      setPinnedPromptBotId(null);
      setInputFocused(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [promptBotId, pickerOpen]);

  const sendWithBot = (bot, promptText) => {
    const text = String(promptText ?? "").trim();
    if (!text || !bot) return;
    setActiveDesignBot(bot.id);
    const editor = typeof window !== "undefined" ? window.__vooEditor : null;
    const selectedNode = editor?.getSelected?.() ?? null;
    const context = selectedNode ? extractNodeContext(selectedNode) : null;

    // Launch the Bot immediately from the bottom-right corner onto the canvas
    if (editor) {
      const target = computeInitialAgentCursorPoint(editor);
      const launch = computeDockLaunchPoint(editor, target);
      setAgentCursor({
        x: launch.x,
        y: launch.y,
        bot,
        status: t("agent.canvas.thinking"),
        mood: "thinking",
        editor,
        durationMs: 30000,
        travelMs: 0,
      });
      setAgentCursor({
        x: target.x,
        y: target.y,
        bot,
        status: t("agent.canvas.thinking"),
        mood: "thinking",
        editor,
        durationMs: 30000,
        travelMs: 420,
      });
    }

    // Dispatch headlessly so the Bot draws on canvas without opening the side rail
    dispatchToAgent({ prompt: text, context, autoSend: true, headless: true });
    setDraft("");
    setHoveredBotId(null);
    setPinnedPromptBotId(null);
    setInputFocused(false);
    setPickerOpen(false);
  };

  const handleClickBot = (bot) => {
    cancelLeaveTimer();
    setActiveDesignBot(bot.id);
    setPickerOpen(false);
    if (pinnedPromptBotId === bot.id) {
      setPinnedPromptBotId(null);
      setHoveredBotId(null);
      setInputFocused(false);
      return;
    }
    setPinnedPromptBotId(bot.id);
    setHoveredBotId(bot.id);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div
      ref={dockRef}
      data-testid="design-bot-dock"
      onMouseEnter={cancelLeaveTimer}
      onMouseLeave={scheduleCloseHover}
      className="absolute bottom-4 right-4 z-[60] flex flex-col items-end gap-2 select-none"
    >
      {/* Compact borderless squad picker matching VOO's floating popovers */}
      {pickerOpen && (
        <div
          data-testid="design-bot-dock-picker"
          role="dialog"
          aria-label={t("agent.bot.dock.manage")}
          className="w-[228px] rounded-2xl bg-neutral-900/95 p-1.5 shadow-pop backdrop-blur-md"
        >
          <div className="flex flex-col gap-0.5">
            {allBots.map((bot) => {
              const pinned = pinnedIds.has(bot.id);
              const onlyOne = pinned && dockBots.length <= 1;
              return (
                <button
                  key={bot.id}
                  type="button"
                  data-testid={`design-bot-dock-toggle-${bot.id}`}
                  aria-pressed={pinned}
                  disabled={onlyOne}
                  onClick={() => toggleDockBot(bot.id)}
                  className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors ${
                    pinned
                      ? "bg-white/[0.08] text-white"
                      : "text-neutral-300 hover:bg-white/[0.06]"
                  } ${onlyOne ? "cursor-default" : "cursor-pointer"}`}
                >
                  <DesignBotAvatar bot={bot} size={22} />
                  <span className="text-[11px] font-medium">{bot.bot.codename}</span>
                  <span className="min-w-0 flex-1 truncate text-[10px] text-neutral-400">
                    {t(bot.bot.roleKey)}
                  </span>
                  {pinned && (
                    <Check
                      size={13}
                      strokeWidth={1.75}
                      className="shrink-0 text-neutral-200"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Minimal borderless quick-prompt pill matching VOO's floating quickbar */}
      {promptBot && !pickerOpen && !(agentGenerating && promptBot.id === activeBot?.id) && (
        <form
          data-testid="design-bot-quick-prompt"
          data-bot-id={promptBot.id}
          onMouseEnter={cancelLeaveTimer}
          onSubmit={(event) => {
            event.preventDefault();
            sendWithBot(promptBot, draft);
          }}
          className="flex h-9 w-[264px] items-center gap-1.5 rounded-full bg-neutral-900/95 pl-3.5 pr-1.5 shadow-pop backdrop-blur-md"
        >
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            onKeyDown={(event) => event.stopPropagation()}
            data-testid="design-bot-quick-input"
            placeholder={t("agent.bot.dock.quickPlaceholder", {
              name: promptBot.bot.codename,
            })}
            aria-label={t("agent.bot.dock.quickPlaceholder", {
              name: promptBot.bot.codename,
            })}
            className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            data-testid="design-bot-quick-submit"
            aria-label={t("agent.bot.dock.send", {
              name: promptBot.bot.codename,
            })}
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#E5B2FF] text-black transition-opacity hover:bg-[#eed0ff] disabled:opacity-30"
          >
            <ArrowUp size={12} strokeWidth={2} />
          </button>
        </form>
      )}

      {/* Bottom-right squad lineup */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="design-bot-dock-add"
          aria-label={t("agent.bot.dock.manage")}
          title={t("agent.bot.dock.manage")}
          aria-expanded={pickerOpen}
          onClick={() => {
            setPickerOpen((prev) => !prev);
            setHoveredBotId(null);
            setPinnedPromptBotId(null);
          }}
          className={`flex size-7 items-center justify-center rounded-full bg-neutral-900/80 text-neutral-400 shadow-pop backdrop-blur-md transition-all hover:bg-neutral-800 hover:text-white ${
            pickerOpen ? "opacity-100 text-white" : "opacity-45 hover:opacity-100"
          }`}
        >
          <Plus size={13} strokeWidth={2} />
        </button>

        {dockBots.map((bot, index) => {
          const isDeployed = agentGenerating && bot.id === activeBot?.id;
          const isPromptOpen = promptBotId === bot.id && !isDeployed;
          const justReturned = returnedBotId === bot.id && !isDeployed;
          return (
            <div key={bot.id} className="relative flex size-12 items-center justify-center">
              {isDeployed ? (
                <button
                  type="button"
                  data-testid="design-bot-deployed-slot"
                  data-bot-id={bot.id}
                  onClick={() => onOpenPanel?.()}
                  aria-label={`${bot.bot.codename} · ${t("agent.panel.open")}`}
                  title={`${bot.bot.codename} · ${t("agent.panel.open")}`}
                  className="flex size-9 items-center justify-center rounded-full bg-neutral-900/70 shadow-pop backdrop-blur-md transition-transform hover:scale-105"
                >
                  <span
                    className="size-2.5 rounded-full animate-pulse"
                    style={{ backgroundColor: bot.bot.color }}
                  />
                </button>
              ) : null}

              <button
                type="button"
                onMouseEnter={() => {
                  cancelLeaveTimer();
                  if (!pickerOpen && !isDeployed) setHoveredBotId(bot.id);
                }}
                onClick={() => handleClickBot(bot)}
                aria-label={`${bot.bot.codename} · ${t("agent.panel.open")}`}
                title={`${bot.bot.codename} · ${t(bot.bot.roleKey)}`}
                data-testid={index === 0 ? "design-bot-fab" : `design-bot-dock-item-${bot.id}`}
                data-bot-id={bot.id}
                data-deployed={isDeployed ? "true" : "false"}
                aria-hidden={isDeployed || undefined}
                tabIndex={isDeployed ? -1 : 0}
                className={`voo-ai-fab absolute inset-0 flex size-12 items-center justify-center rounded-2xl bg-transparent transition-all duration-300 ${
                  isDeployed
                    ? "pointer-events-none -translate-x-8 -translate-y-8 scale-50 opacity-0"
                    : isPromptOpen
                      ? "-translate-y-1.5 scale-110 opacity-100"
                      : "translate-x-0 translate-y-0 scale-100 opacity-100"
                }`}
              >
                <span
                  className="voo-ai-fab-icon flex items-center justify-center"
                  style={{ animationDelay: `${index * -0.55}s` }}
                >
                  <DesignBotAvatar
                    bot={bot}
                    size={44}
                    mood={justReturned ? "happy" : "idle"}
                    animated
                  />
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

DesignBotDock.propTypes = {
  activeBot: PropTypes.object,
  agentGenerating: PropTypes.bool,
  onOpenPanel: PropTypes.func,
  initialHoveredBotId: PropTypes.string,
};
