import PropTypes from "prop-types";
import { Loader2 } from "lucide-react";
import DesignBotAvatar from "./design_bot_avatar.jsx";

/**
 * The in-transcript status row while a turn runs. Names the local model during
 * its cold-start window instead of showing a generic "Working…".
 */
export default function AgentBusyStatus({
  bot,
  t,
  pipelineProgress = null,
  streamingText = "",
  localModelLoading = false,
  localModelName = "",
}) {
  const pipelineStage = pipelineProgress
    ? t(
        `agent.authoring.${
          pipelineProgress.status === "cancelled" || pipelineProgress.status === "failed"
            ? pipelineProgress.status
            : pipelineProgress.stage
        }`,
      )
    : "";
  return (
    <li
      data-testid="agent-busy-status"
      data-local-loading={localModelLoading ? "true" : "false"}
      className="flex items-center gap-2 text-[12px] text-neutral-400"
    >
      <DesignBotAvatar bot={bot} size={20} mood="thinking" />
      {localModelLoading ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <Loader2
            size={13}
            className="animate-spin"
            aria-hidden="true"
            data-testid="local-model-spinner"
          />
          <span className="truncate">
            {t("agent.panel.loadingLocalModel", { model: localModelName })}
          </span>
        </span>
      ) : (
        pipelineStage || streamingText || t("agent.panel.busy")
      )}
    </li>
  );
}

AgentBusyStatus.propTypes = {
  bot: PropTypes.object,
  t: PropTypes.func.isRequired,
  pipelineProgress: PropTypes.object,
  streamingText: PropTypes.string,
  localModelLoading: PropTypes.bool,
  localModelName: PropTypes.string,
};
