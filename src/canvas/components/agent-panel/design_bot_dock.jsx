import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { ArrowUp, ArrowUpRight, Check, Plus, X } from "lucide-react";
import {
  getDesignBots,
  setActiveDesignBot,
} from "../../../shared/agent_persona.js";
import { useI18n } from "../../use_i18n.js";
import { dispatchToAgent } from "../dispatch_to_agent.js";
import { extractNodeContext } from "../editor_contextual_ai_input.jsx";
import DesignBotAvatar from "./design_bot_avatar.jsx";
import { useDockDesignBots } from "./use_active_design_bot.js";

/**
 * Playful bottom-right Design Bot squad dock.
 * - Renders whichever Design Bots the user has pinned side-by-side in the corner.
 * - Hovering any bot pops up a quick-prompt bubble right above it so the user
 *   can type a request (or click a starter chip) and immediately send that bot
 *   to work on the canvas.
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const leaveTimerRef = useRef(null);
  const dockRef = useRef(null);
  const inputRef = useRef(null);

  const allBots = getDesignBots("menu");
  const pinnedIds = new Set(dockBots.map((b) => b.id));
  const hoveredBot = dockBots.find((b) => b.id === hoveredBotId) ?? null;

  const cancelLeaveTimer = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const scheduleCloseHover = () => {
    cancelLeaveTimer();
    if (inputFocused || draft.trim()) return;
    leaveTimerRef.current = setTimeout(() => {
      setHoveredBotId(null);
    }, 180);
  };

  useEffect(() => () => cancelLeaveTimer(), []);

  // Dismiss popover / quick bubble on outside click or Escape
  useEffect(() => {
    if (!hoveredBotId && !pickerOpen) return undefined;
    const onPointerDown = (event) => {
      if (dockRef.current?.contains(event.target)) return;
      setPickerOpen(false);
      setHoveredBotId(null);
      setInputFocused(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setPickerOpen(false);
      setHoveredBotId(null);
      setInputFocused(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [hoveredBotId, pickerOpen]);

  const sendWithBot = (bot, promptText) => {
    const text = String(promptText ?? "").trim();
    if (!text || !bot) return;
    setActiveDesignBot(bot.id);
    const editor = typeof window !== "undefined" ? window.__vooEditor : null;
    const selectedNode = editor?.getSelected?.() ?? null;
    const context = selectedNode ? extractNodeContext(selectedNode) : null;
    dispatchToAgent({ prompt: text, context, autoSend: true });
    setDraft("");
    setHoveredBotId(null);
    setInputFocused(false);
    setPickerOpen(false);
    onOpenPanel?.();
  };

  const handleOpenBot = (bot) => {
    setActiveDesignBot(bot.id);
    setHoveredBotId(null);
    setPickerOpen(false);
    onOpenPanel?.();
  };

  return (
    <div
      ref={dockRef}
      data-testid="design-bot-dock"
      onMouseEnter={cancelLeaveTimer}
      onMouseLeave={scheduleCloseHover}
      className="absolute bottom-4 right-4 z-[60] flex flex-col items-end gap-2"
    >
      {/* Squad Picker Popover: toggle which of the 7 Design Bots stand in the corner */}
      {pickerOpen && (
        <div
          data-testid="design-bot-dock-picker"
          role="dialog"
          aria-label={t("agent.bot.dock.manage")}
          className="w-[272px] rounded-2xl border border-white/10 bg-neutral-950/95 p-2.5 shadow-panel backdrop-blur-md"
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[11px] font-medium text-neutral-200">
              {t("agent.bot.dock.manage")}
            </span>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              aria-label={t("common.close")}
              className="flex size-5 items-center justify-center rounded-md text-neutral-400 hover:bg-white/10 hover:text-white"
            >
              <X size={12} strokeWidth={1.75} />
            </button>
          </div>
          <p className="mb-2 px-1 text-[10px] text-neutral-400">
            {t("agent.bot.dock.pinHint")}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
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
                  className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-all ${
                    pinned
                      ? "bg-white/[0.08] text-white"
                      : "border-white/[0.06] bg-white/[0.02] text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
                  } ${onlyOne ? "cursor-default" : "cursor-pointer"}`}
                  style={pinned ? { borderColor: bot.bot.color } : undefined}
                >
                  <DesignBotAvatar bot={bot} size={22} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold">
                      {bot.bot.codename}
                    </div>
                    <div className="truncate text-[9px] text-neutral-400">
                      {t(bot.bot.roleKey)}
                    </div>
                  </div>
                  {pinned && (
                    <Check
                      size={12}
                      strokeWidth={2}
                      className="shrink-0"
                      style={{ color: bot.bot.color }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Hover Quick-Prompt Bubble: type directly or tap a starter chip to dispatch */}
      {hoveredBot && !pickerOpen && (
        <div
          data-testid="design-bot-quick-prompt"
          data-bot-id={hoveredBot.id}
          onMouseEnter={cancelLeaveTimer}
          className="w-[296px] rounded-2xl border bg-neutral-950/95 p-2.5 shadow-panel backdrop-blur-md transition-all"
          style={{ borderColor: hoveredBot.bot.color }}
        >
          <div className="mb-2 flex items-center gap-2">
            <DesignBotAvatar bot={hoveredBot} size={20} mood="idle" />
            <span className="text-[12px] font-semibold text-white">
              {hoveredBot.bot.codename}
            </span>
            <span className="min-w-0 flex-1 truncate text-[10px] text-neutral-400">
              {t(hoveredBot.bot.roleKey)}
            </span>
            <button
              type="button"
              onClick={() => handleOpenBot(hoveredBot)}
              title={t("agent.bot.dock.openPanel")}
              aria-label={t("agent.bot.dock.openPanel")}
              className="flex size-6 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <ArrowUpRight size={13} strokeWidth={1.75} />
            </button>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              sendWithBot(hoveredBot, draft);
            }}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-neutral-900/90 px-2.5 py-1.5 focus-within:border-white/25"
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
                name: hoveredBot.bot.codename,
              })}
              className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              data-testid="design-bot-quick-submit"
              aria-label={t("agent.bot.dock.send", {
                name: hoveredBot.bot.codename,
              })}
              className="flex size-6 shrink-0 items-center justify-center rounded-full text-white transition-opacity disabled:opacity-35"
              style={{ backgroundColor: hoveredBot.bot.color }}
            >
              <ArrowUp size={13} strokeWidth={2.25} />
            </button>
          </form>
          {hoveredBot.bot.suggestionKeys?.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {hoveredBot.bot.suggestionKeys.slice(0, 2).map((key) => {
                const label = t(key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => sendWithBot(hoveredBot, label)}
                    className="max-w-full truncate rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[10px] text-neutral-300 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bottom-right Squad Lineup */}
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
          }}
          className={`flex size-7 items-center justify-center rounded-full border border-white/10 bg-neutral-900/75 text-neutral-400 transition-all hover:bg-neutral-800 hover:text-white ${
            pickerOpen ? "opacity-100 text-white" : "opacity-45 hover:opacity-100"
          }`}
        >
          <Plus size={13} strokeWidth={2} />
        </button>

        {dockBots.map((bot, index) => {
          const isHovered = hoveredBotId === bot.id;
          const isThinking = agentGenerating && bot.id === activeBot?.id;
          return (
            <button
              key={bot.id}
              type="button"
              onMouseEnter={() => {
                cancelLeaveTimer();
                if (!pickerOpen) setHoveredBotId(bot.id);
              }}
              onClick={() => handleOpenBot(bot)}
              aria-label={`${bot.bot.codename} · ${t("agent.panel.open")}`}
              title={`${bot.bot.codename} · ${t(bot.bot.roleKey)}`}
              data-testid={index === 0 ? "design-bot-fab" : `design-bot-dock-item-${bot.id}`}
              data-bot-id={bot.id}
              className={`voo-ai-fab flex size-12 items-center justify-center rounded-2xl bg-transparent transition-transform duration-150 ${
                isHovered ? "-translate-y-1.5 scale-110" : ""
              }`}
            >
              <span
                className="voo-ai-fab-icon flex items-center justify-center"
                style={{ animationDelay: `${index * -0.55}s` }}
              >
                <DesignBotAvatar
                  bot={bot}
                  size={44}
                  mood={isThinking ? "thinking" : "idle"}
                  animated
                />
              </span>
            </button>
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
};
