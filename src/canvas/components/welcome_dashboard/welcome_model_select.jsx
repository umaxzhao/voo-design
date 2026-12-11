import { useI18n } from "../../use_i18n.js";
import { openAgentModelSettings } from "../agent-panel/model-settings.js";
import { openSignIn } from "../agent-panel/sign_in.js";
import { useUserStore } from "../../store/user_store.js";
import { PROVIDER_ID } from "../../../shared/providers.js";
import { VOO_TRIAL_MODEL_ID } from "../onboarding/account_defaults.js";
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
  const signedIn = useUserStore((state) => Boolean(state.user?.isLoggedIn));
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
  // A paid VOO Cloud model stays selected after signing out. It is no longer
  // in the list, so the trigger shows only its placeholder; without this hint
  // the guest cannot tell that the model needs an account, and the agent panel
  // already offers the same next step.
  const selectedNeedsAccount =
    !signedIn &&
    String(selectedModel ?? "").startsWith(`${PROVIDER_ID.CREDITS}::`) &&
    !String(selectedModel).endsWith(`::${VOO_TRIAL_MODEL_ID}`) &&
    !options.some((option) => option.value === selectedModel);
  return (
    <>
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
      {selectedNeedsAccount ? (
        <button
          type="button"
          data-testid="welcome-model-signin"
          title={t("agent.guestHint.signIn")}
          onClick={() => openSignIn()}
          className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-black transition-opacity hover:opacity-90"
        >
          {t("user.signIn")}
        </button>
      ) : null}
    </>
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
