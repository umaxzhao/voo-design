import PropTypes from "prop-types";
import { useAgentEnabled } from "../use_editor_setting.js";
import { useDockDesignBots } from "./agent-panel/use_active_design_bot.js";

function botLabel(bot, t) {
  if (bot?.name) return bot.name;
  if (bot?.nameKey && typeof t === "function") {
    const translated = t(bot.nameKey);
    if (translated && translated !== bot.nameKey) return translated;
  }
  return bot?.id || "Bot";
}

/** Compact row of `@Bot` quick-mention pills inside canvas comment composers. */
export default function CommentBotMentionBar({ onPick, t }) {
  const agentEnabled = useAgentEnabled();
  const dockBots = useDockDesignBots();
  if (!agentEnabled || !Array.isArray(dockBots) || dockBots.length === 0) return null;

  return (
    <div
      data-testid="comment-bot-mention-bar"
      className="mt-1.5 flex flex-wrap items-center gap-1"
    >
      {dockBots.slice(0, 4).map((bot) => {
        const name = botLabel(bot, t);
        return (
          <button
            key={bot.id}
            type="button"
            data-testid={`comment-mention-bot-${bot.id}`}
            onClick={() => onPick(name)}
            className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] leading-none text-neutral-300 outline-none transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: bot.color || "#a7ffd4" }}
            />
            <span>@{name}</span>
          </button>
        );
      })}
    </div>
  );
}

CommentBotMentionBar.propTypes = {
  onPick: PropTypes.func.isRequired,
  t: PropTypes.func,
};
