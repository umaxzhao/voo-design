import { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { Check, Pin } from "lucide-react";
import { getDesignBotRole, getDesignBots } from "../../../shared/agent_persona.js";
import DesignBotAvatar from "./design_bot_avatar.jsx";
import { useDockDesignBots } from "./use_active_design_bot.js";
import { closeMenuOnTab } from "../editor_menu_navigation.js";
import EditorTooltip from "../editor_tooltip.jsx";

function focusMenuItem(item) {
  item?.focus({ preventScroll: true });
  item?.scrollIntoView?.({ block: "nearest", inline: "nearest", container: "nearest" });
}

/** Compact popover for switching the active Design Bot from the panel header. */
export default function DesignBotMenu({
  activeBotId,
  onSelect,
  onClose,
  triggerRef,
  t,
}) {
  const menuRef = useRef(null);
  const bots = getDesignBots("menu");
  const [dockBots, toggleDockBot] = useDockDesignBots();
  const dockedIds = new Set(dockBots.map((b) => b.id));

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return undefined;
    const selected =
      menu.querySelector('[role="menuitemradio"][aria-checked="true"]') ??
      menu.querySelector('[role="menuitemradio"]');
    focusMenuItem(selected);

    const dismiss = (event) => {
      if (
        !menu.contains(event.target) &&
        !triggerRef?.current?.contains(event.target)
      ) {
        onClose();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [triggerRef, onClose]);

  const onKeyDown = (event) => {
    if (closeMenuOnTab(event, { onClose, returnFocusTo: triggerRef?.current })) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      triggerRef?.current?.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const options = [
      ...(menuRef.current?.querySelectorAll(
        '[role="menuitemradio"], [role="menuitemcheckbox"]',
      ) ?? []),
    ];
    if (!options.length) return;
    const index = options.indexOf(document.activeElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End" || (index < 0 && event.key === "ArrowUp")
          ? options.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) %
            options.length;
    focusMenuItem(options[next]);
  };

  return (
    <div
      ref={menuRef}
      id="design-bot-menu"
      role="menu"
      aria-label={t("agent.bot.rosterTitle")}
      onKeyDown={onKeyDown}
      data-testid="design-bot-menu"
      className="absolute left-3 right-3 top-12 z-40 max-h-[380px] overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#141414] p-1.5 shadow-panel"
    >
      <div role="presentation" className="px-2.5 pb-1 pt-1 text-[10px] font-medium text-neutral-400">
        {t("agent.bot.rosterTitle")}
      </div>
      <div className="flex flex-col gap-0.5">
        {bots.map((bot) => {
          const isActive = bot.id === activeBotId;
          const isPinned = dockedIds.has(bot.id);
          return (
            <div
              key={bot.id}
              className={`flex w-full items-center gap-1 rounded-xl pr-1 transition-colors ${
                isActive
                  ? "bg-white/[0.08] text-white"
                  : "text-neutral-200 hover:bg-white/[0.06]"
              }`}
            >
              <button
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                data-testid={`design-bot-option-${bot.id}`}
                onClick={() => {
                  onSelect(bot.id);
                  onClose();
                  triggerRef?.current?.focus();
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left"
              >
                <DesignBotAvatar bot={bot} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-semibold text-neutral-100">
                      {bot.bot.codename}
                    </span>
                    <span className="truncate text-[10px] text-neutral-400">
                      {getDesignBotRole(bot, t)}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-neutral-400">
                    {bot.bot.traitKey ? t(bot.bot.traitKey) : bot.instructions || ""}
                  </p>
                </div>
                {isActive && (
                  <Check
                    size={14}
                    strokeWidth={1.5}
                    className="shrink-0 text-neutral-200"
                    aria-hidden="true"
                  />
                )}
              </button>
              <EditorTooltip title={t("agent.bot.dock.manage")} className="shrink-0">
              <button
                type="button"
                role="menuitemcheckbox"
                data-testid={`design-bot-pin-${bot.id}`}
                aria-checked={isPinned}
                title={t("agent.bot.dock.manage")}
                aria-label={`${t("agent.bot.dock.manage")} ${bot.bot.codename}`}
                onClick={(event) => {
                  event.stopPropagation();
                  toggleDockBot(bot.id);
                }}
                className={`flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/10 ${
                  isPinned ? "text-white" : "text-neutral-400 hover:text-neutral-200"
                }`}
                style={isPinned ? { color: bot.bot.color } : undefined}
              >
                <Pin size={16} strokeWidth={1.75} />
              </button>
              </EditorTooltip>
            </div>
          );
        })}
      </div>
    </div>
  );
}

DesignBotMenu.propTypes = {
  activeBotId: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  triggerRef: PropTypes.object,
  t: PropTypes.func.isRequired,
};
