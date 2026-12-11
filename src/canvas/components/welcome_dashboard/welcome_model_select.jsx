import { useI18n } from "../../use_i18n.js";
import { openAgentModelSettings } from "../agent-panel/model-settings.js";
import PropTypes from "prop-types";
import FlatSelect from "../flat_select.jsx";
import { ProviderLogo } from "../provider_icons.jsx";
import { getModelDisplayParts } from "../agent-panel/model_catalog.js";
import { localModelFitText } from "../agent-panel/local_model_fit.js";

/** Render outside the welcome scroll container so every model remains reachable. */
export default function WelcomeModelSelect({
  label,
  modelGroups = [],
  selectedModel,
  onSelectModel,
  className = "min-w-0 max-w-64 shrink",
  triggerClassName = "!h-9 !w-auto !max-w-full !gap-1.5 !rounded-xl !bg-transparent !px-2 !text-xs !text-neutral-300 hover:!bg-white/[0.06]",
}) {
  const { t } = useI18n();
  const options = modelGroups.flatMap((group) =>
    group.models.map((model) => {
      const parts = getModelDisplayParts(model.id, modelGroups);
      const fitText = model.localFit
        ? localModelFitText(model.localFit, {
            modelId: String(model.id).replace(/^local::/, ""),
            plannedModelId: model.localPlannedModelId,
            plannedModelLabel: model.localPlannedModelId
              ? getModelDisplayParts(`local::${model.localPlannedModelId}`, modelGroups).modelName
              : "",
          })
        : "";
      return {
        value: model.id,
        label: `${parts.modelName}${parts.tier}${fitText ? ` · ${fitText}` : ""}`,
        group: {
          id: group.cliId,
          label: group.name,
          icon: (
            <ProviderLogo
              providerId={parts.providerId ?? group.cliId}
              size={14}
            />
          ),
        },
        icon: (
          <ProviderLogo
            providerId={parts.providerId ?? group.cliId}
            size={14}
          />
        ),
      };
    }),
  );
  if (!options.length) {
    return (
      <div className={`welcome-composer-model-select ${className}`}>
        <button type="button" aria-label={label} onClick={openAgentModelSettings}
          className={`flex min-h-9 items-center text-left text-xs text-neutral-300 ${triggerClassName}`}>
          {t("agent.connection.configureApi")}
        </button>
      </div>
    );
  }
  return (
    <FlatSelect
      value={options.some(option => option.value === selectedModel) ? selectedModel : ""}
      onChange={onSelectModel}
      label={label}
      placeholder={t("agent.selectModel")}
      options={options}
      className={`welcome-composer-model-select ${className}`}
      triggerClassName={triggerClassName}
      panelClassName="!z-[400]"
      portal
    />
  );
}

WelcomeModelSelect.propTypes = {
  label: PropTypes.string.isRequired,
  modelGroups: PropTypes.array,
  selectedModel: PropTypes.string,
  onSelectModel: PropTypes.func,
  className: PropTypes.string,
  triggerClassName: PropTypes.string,
};
