import PropTypes from "prop-types";
import DesignBotAvatar from "./design_bot_avatar.jsx";
import { getDesignBotById } from "../../../shared/agent_persona.js";

/** Default author for legacy messages saved before bot attribution existed. */
export const DEFAULT_MESSAGE_BOT_ID = "general";

/**
 * Bot that produced a transcript item. Legacy items fall back to the default
 * bot instead of following the currently active one, so shared history does
 * not change author when the user switches bots.
 */
export function messageBotId(item) {
  const id = item?.botId;
  return typeof id === "string" && id ? id : DEFAULT_MESSAGE_BOT_ID;
}

/** Name + avatar attribution for one message in the shared conversation. */
export default function MessageBotBadge({ item, t }) {
  const bot = getDesignBotById(messageBotId(item));
  const name = bot.bot.codename;
  return (
    <div
      data-testid="message-bot-badge"
      data-bot-id={bot.id}
      aria-label={t("agent.message.byBot", { bot: name })}
      className="flex min-w-0 max-w-full items-center gap-1.5 px-1 text-[11px] font-medium text-neutral-400"
    >
      <DesignBotAvatar bot={bot} size={16} />
      <span className="truncate" title={name}>{name}</span>
    </div>
  );
}

MessageBotBadge.propTypes = {
  item: PropTypes.object,
  t: PropTypes.func.isRequired,
};
