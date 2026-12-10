import PropTypes from "prop-types";
import { ProviderLogo } from "../provider_icons.jsx";
import { findModelGroup, getModelDisplayParts } from "./model_catalog.js";

/** Compact model name: provider mark followed directly by model and tier. */
export default function AgentModelLabel({ modelId, modelGroups, size = 12, className = "" }) {
  const discovered = modelGroups && findModelGroup(modelId, modelGroups);
  const { providerId, platformName, modelName, tier } = getModelDisplayParts(
    modelId,
    discovered ? [discovered.group] : undefined,
  );
  const accessibleName = [platformName, modelName, tier].filter(Boolean).join(" ");

  return (
    <span
      aria-label={accessibleName}
      className={`inline-flex min-w-0 items-center overflow-hidden whitespace-nowrap ${className}`}
      data-testid="agent-model-name"
    >
      {providerId ? (
        <ProviderLogo
          providerId={providerId}
          size={size}
          className="mr-0"
        />
      ) : null}
      <span className="truncate">{modelName}{tier}</span>
    </span>
  );
}

AgentModelLabel.propTypes = {
  modelId: PropTypes.string,
  modelGroups: PropTypes.array,
  size: PropTypes.number,
  className: PropTypes.string,
};
