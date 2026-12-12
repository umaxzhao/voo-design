import { setActiveBotModel } from "../../agent/agent-model-selection.js";
import { resolveCodexModelPreference } from "../../../shared/agent-defaults.js";
import { getDiscoveredModels } from "../agent-panel/model_discovery.js";

/**
 * The default `cli:model` each onboarding agent runs. The panel sends turns to
 * the local CLI for these ids, so choosing an agent selects its CLI and model.
 */
export const AGENT_DEFAULT_MODELS = Object.freeze({
  claude: "claude:claude-opus-5-5",
  codex: "codex:gpt-6-astra",
  antigravity: "antigravity:gemini-4-neon-medium",
  "deepseek-harness": null,
});

/** Codex prefers 6.3 only when the installed CLI advertises it. */
export function codexDefaultModel(availableModels = getDiscoveredModels("codex")) {
  const availableIds = Array.isArray(availableModels)
    ? availableModels.map((model) => model.id)
    : null;
  return `codex:${resolveCodexModelPreference({ availableIds }).modelId}`;
}

/** Writes the default model for the chosen agent into the agent settings. */
export function applyAgentModel(agent) {
  // An external Harness connects to VOO through MCP and selects its own
  // profile model. Never persist a model route our agent runner cannot use.
  if (Object.hasOwn(AGENT_DEFAULT_MODELS, agent) && AGENT_DEFAULT_MODELS[agent] === null) return false;
  const model =
    agent === "codex"
      ? codexDefaultModel()
      : AGENT_DEFAULT_MODELS[agent] ?? AGENT_DEFAULT_MODELS.claude;
  void setActiveBotModel(model);
  return true;
}
