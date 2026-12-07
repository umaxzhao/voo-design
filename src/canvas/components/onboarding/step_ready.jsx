import PropTypes from "prop-types";
import { getSetting } from "../../../shared/settings.js";
import { useI18n } from "../../use_i18n.js";
import {
  AGENT_NAME_KEYS,
  LIGHTWEIGHT_WEB_PLATFORM,
  ONBOARDING_MODE,
} from "./onboarding_state.js";

/** i18n key of each workspace type's display name. */
const WORKSPACE_NAME_KEYS = {
  electron: "onboardingGuide.workspace.native",
  "web-fsa": "onboardingGuide.workspace.fsa",
  "web-idb": "onboardingGuide.workspace.virtual",
};

const MODE_NAME_KEYS = {
  [ONBOARDING_MODE.LIGHTWEIGHT]: "onboardingGuide.mode.lightweight.title",
  [ONBOARDING_MODE.AGENT]: "onboardingGuide.mode.agent.title",
  [ONBOARDING_MODE.LOCAL]: "onboardingGuide.mode.local.title",
};

const PLATFORM_NAME_KEYS = {
  [LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD]: "onboardingGuide.lightweight.vooCloud",
  [LIGHTWEIGHT_WEB_PLATFORM.GEMINI]: "onboardingGuide.lightweight.gemini",
  [LIGHTWEIGHT_WEB_PLATFORM.CHATGPT]: "onboardingGuide.lightweight.chatgpt",
  [LIGHTWEIGHT_WEB_PLATFORM.NONE]: "onboardingGuide.lightweight.none",
};

function SummaryRow({ testId, label, value, detail }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-1 rounded-2xl bg-white/[0.04] p-4">
      <span className="text-[11px] text-neutral-400">{label}</span>
      <span className="text-xs font-medium text-neutral-100">{value}</span>
      {detail && <span className="truncate font-mono text-[11px] text-neutral-400">{detail}</span>}
    </div>
  );
}

SummaryRow.propTypes = {
  testId: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  detail: PropTypes.string,
};

export default function StepReady({
  selectedMode = ONBOARDING_MODE.AGENT,
  lightweightPlatform = LIGHTWEIGHT_WEB_PLATFORM.GEMINI,
  selectedAgent,
  workspaceConfig,
}) {
  const { t } = useI18n();
  const activePath =
    workspaceConfig?.path || getSetting("voo.workspace.path") || "~/Documents/VOO/Projects";
  const activeType =
    workspaceConfig?.type || getSetting("voo.workspace.type") || "electron";

  return (
    <div className="flex flex-col gap-3">
      <SummaryRow
        testId="onboarding-ready-mode-summary"
        label={t("onboardingGuide.ready.mode")}
        value={t(MODE_NAME_KEYS[selectedMode] || MODE_NAME_KEYS[ONBOARDING_MODE.AGENT])}
      />
      <SummaryRow
        testId="onboarding-ready-workspace-summary"
        label={t("onboardingGuide.ready.workspace")}
        value={t(WORKSPACE_NAME_KEYS[activeType] || WORKSPACE_NAME_KEYS.electron)}
        detail={activePath}
      />
      {selectedMode === ONBOARDING_MODE.LIGHTWEIGHT ? (
        <SummaryRow
          testId="onboarding-ready-agent-summary"
          label={t("onboardingGuide.ready.platform")}
          value={(Array.isArray(lightweightPlatform) ? lightweightPlatform : [lightweightPlatform])
            .map((id) => t(PLATFORM_NAME_KEYS[id] || PLATFORM_NAME_KEYS.gemini))
            .join(" · ")}
        />
      ) : selectedMode === ONBOARDING_MODE.LOCAL ? (
        <SummaryRow
          testId="onboarding-ready-agent-summary"
          label={t("firstRun.provider.label")}
          value={t("onboardingGuide.ready.localValue")}
        />
      ) : (
        <SummaryRow
          testId="onboarding-ready-agent-summary"
          label={t("firstRun.provider.label")}
          value={t(AGENT_NAME_KEYS[selectedAgent] || AGENT_NAME_KEYS.claude)}
        />
      )}
    </div>
  );
}

StepReady.propTypes = {
  selectedMode: PropTypes.string,
  lightweightPlatform: PropTypes.oneOfType([
    PropTypes.string,
    PropTypes.arrayOf(PropTypes.string),
  ]),
  selectedAgent: PropTypes.string.isRequired,
  workspaceConfig: PropTypes.shape({
    path: PropTypes.string,
    type: PropTypes.string,
    name: PropTypes.string,
    isDefault: PropTypes.bool,
    isConfigured: PropTypes.bool,
  }),
};
