import PropTypes from "prop-types";
import DesignBotAvatar from "./design_bot_avatar.jsx";

/** Which Design Bot will answer the next prompt, shown in the composer. */
export default function ComposerBotIdentity({ bot, t }) {
  const name = bot?.bot?.codename ?? "Voo";
  return (
    <span
      data-testid="agent-composer-bot-identity"
      data-bot-id={bot?.id ?? "general"}
      aria-label={t("agent.composer.answeringBot", { bot: name })}
      className="pointer-events-none absolute left-0 top-0.5 flex min-w-0 max-w-[45%] items-center gap-1 pr-1"
    >
      <span data-testid="agent-composer-bot-avatar" className="flex shrink-0">
        <DesignBotAvatar bot={bot} size={18} />
      </span>
      <span className="truncate text-[10px] font-medium text-neutral-400" title={name}>{name}</span>
    </span>
  );
}

ComposerBotIdentity.propTypes = {
  bot: PropTypes.object,
  t: PropTypes.func.isRequired,
};
