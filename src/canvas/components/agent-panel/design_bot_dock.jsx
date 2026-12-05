import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { ArrowUp, Check, Plus } from "lucide-react";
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
 * - Selected Design Bots stand side-by-side in the bottom-right corner.
 * - Hovering any bot reveals a minimal single-row pill input right above it
 *   (borderless dark surface matching VOO's floating quickbar style).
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
      {hoveredBot && !pickerOpen && (
        <form
          data-testid="design-bot-quick-prompt"
          data-bot-id={hoveredBot.id}
          onMouseEnter={cancelLeaveTimer}
          onSubmit={(event) => {
            event.preventDefault();
            sendWithBot(hoveredBot, draft);
          }}
          className="flex h-9 w-[248px] items-center gap-1.5 rounded-full bg-neutral-900/95 pl-3 pr-1.5 shadow-pop backdrop-blur-md"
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
            aria-label={t("agent.bot.dock.quickPlaceholder", {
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
          }}
          className={`flex size-7 items-center justify-center rounded-full bg-neutral-900/80 text-neutral-400 shadow-pop backdrop-blur-md transition-all hover:bg-neutral-800 hover:text-white ${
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
  initialHoveredBotId: PropTypes.string,
};
