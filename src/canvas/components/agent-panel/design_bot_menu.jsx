import { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { Check } from "lucide-react";
import { getDesignBots } from "../../../shared/agent_persona.js";
import DesignBotAvatar from "./design_bot_avatar.jsx";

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

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return undefined;
    const selected =
      menu.querySelector('[aria-selected="true"]') ?? menu.querySelector("button");
    selected?.focus({ preventScroll: true });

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
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      triggerRef?.current?.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const options = [
      ...(menuRef.current?.querySelectorAll('[role="option"]') ?? []),
    ];
    if (!options.length) return;
    const index = options.indexOf(document.activeElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? options.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) %
            options.length;
    options[next]?.focus();
  };

  return (
    <div
      ref={menuRef}
      id="design-bot-menu"
      role="listbox"
      aria-label={t("agent.bot.rosterTitle")}
      onKeyDown={onKeyDown}
      data-testid="design-bot-menu"
      className="absolute left-3 right-3 top-12 z-40 max-h-[380px] overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#141414] p-1.5 shadow-panel"
    >
      <div className="px-2.5 pb-1 pt-1 text-[10px] font-medium text-neutral-400">
        {t("agent.bot.rosterTitle")}
      </div>
      <div className="flex flex-col gap-0.5">
        {bots.map((bot) => {
          const isActive = bot.id === activeBotId;
          return (
            <button
              key={bot.id}
              type="button"
              role="option"
              aria-selected={isActive}
              data-testid={`design-bot-option-${bot.id}`}
              onClick={() => {
                onSelect(bot.id);
                onClose();
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                isActive
                  ? "bg-white/[0.08] text-white"
                  : "text-neutral-200 hover:bg-white/[0.06]"
              }`}
            >
              <DesignBotAvatar bot={bot} size={28} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-semibold text-neutral-100">
                    {bot.bot.codename}
                  </span>
                  <span className="truncate text-[10px] text-neutral-400">
                    {t(bot.bot.roleKey)}
                  </span>
                </div>
                <p className="truncate text-[11px] text-neutral-400">
                  {t(bot.bot.traitKey)}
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
