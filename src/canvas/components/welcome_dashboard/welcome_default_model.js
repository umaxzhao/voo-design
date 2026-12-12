import {
  DEFAULT_AGENT_MODEL,
  PREFERRED_CODEX_MODEL,
} from "../../../shared/agent-defaults.js";
import {
  RETIRED_VOO_CLOUD_AGENT_MODELS,
  VOO_CLOUD_DEFAULT_AGENT_MODEL,
} from "../onboarding/account_defaults.js";

/**
 * The model the welcome composer starts on.
 *
 * A signed-out visitor on the hosted app has no provider to run the built-in
 * CLI default with, while the free trial is listed in the picker under VOO
 * Cloud. The agent panel already switches a guest onto it; the welcome screen
 * kept the CLI default, so the first Create started a run that could not work
 * and the picker showed a model it did not even list.
 *
 * Only an unset model, the built-in default, or a retired VOO Cloud default is
 * replaced: a model the user picked on purpose stays. Hosted guests use the
 * trial gateway; other welcome sessions start on the preferred Codex model.
 */
export function welcomeDefaultModel({
  storedModel,
  signedIn = false,
  hosted = false,
} = {}) {
  const current =
    typeof storedModel === "string" && storedModel
      ? storedModel
      : DEFAULT_AGENT_MODEL;
  const nothingChosen =
    current === DEFAULT_AGENT_MODEL ||
    RETIRED_VOO_CLOUD_AGENT_MODELS.includes(current);
  if (!signedIn && hosted && nothingChosen) {
    return VOO_CLOUD_DEFAULT_AGENT_MODEL;
  }
  if (nothingChosen) return `codex:${PREFERRED_CODEX_MODEL}`;
  return current;
}
