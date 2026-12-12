/**
 * Model catalog shared by the agent panel and the welcome dashboard.
 *
 * Keeping the catalog here (instead of inside `canvas_agent_panel.jsx`) lets the
 * welcome screen show the same real provider/model list without importing the
 * whole agent runtime. The panel re-exports these symbols for backwards
 * compatibility with existing tests and callers.
 */
import {
  CLAUDE_MODELS,
  CODEX_MODELS,
  PREFERRED_CODEX_MODEL,
  latestModelVersions,
} from "../../../shared/agent-defaults.js";
import {
  VOO_COMPANION_LLM,
  getCatalogModelById,
} from "../../../shared/local_engine_contract.js";
import { ANTIGRAVITY_TEXT_MODELS, PROVIDER_ID } from "../../../shared/providers.js";
import { getDiscoveredModels } from "./model_discovery.js";
import { customModelGroups } from "../../agent/custom-model-groups.js";
import { isVooTrialModel, VOO_CLOUD_PREFERRED_LLM_MODEL_ID } from "../onboarding/account_defaults.js";

/** Available CLI agent model groups for selection. */
export const CLI_MODEL_GROUPS = [
  {
    cliId: "claude",
    name: "Claude Code",
    models: CLAUDE_MODELS.map((model) => ({
      id: `claude:${model.id}`,
      label: `Claude ${model.label}`,
    })),
  },
  {
    cliId: "codex",
    name: "Codex",
    models: CODEX_MODELS.map((model) => ({
      ...model,
      id: `codex:${model.id}`,
    })),
  },
  {
    cliId: "antigravity",
    name: "Antigravity",
    models: ANTIGRAVITY_TEXT_MODELS.map((model) => ({
      id: `antigravity:${model.id}`,
      label: model.label,
    })),
  },
];

/** Built-in VOO Local Engine multimodal LLM group (no cloud API key required). */
export const LOCAL_ENGINE_MODEL_GROUP = {
  cliId: "local",
  name: "VOO Local Engine",
  // `sizeBytes` is the static catalog size, shown with an "engine offline"
  // note when the local daemon cannot be reached for a live fit verdict.
  models: [
    {
      id: `local::${VOO_COMPANION_LLM.id}`,
      label: VOO_COMPANION_LLM.label,
      sizeBytes: VOO_COMPANION_LLM.sizeBytes,
    },
    {
      id: "local::qwen4-35b-a3b-iq4xs",
      label: "Qwen 4 35B A3B (Local)",
      sizeBytes: getCatalogModelById("qwen4-35b-a3b-iq4xs")?.expectedBytes,
    },
    {
      id: "local::qwen4-35b-a3b-q4km",
      label: "Qwen 4 35B A3B Q4_K_M (Local)",
      sizeBytes: getCatalogModelById("qwen4-35b-a3b-q4km")?.expectedBytes,
    },
  ],
};

/** Show the preferred Astra as unavailable instead of silently substituting. */
function withPreferredCodexModel(models) {
  const preferred = {
    id: `codex:${PREFERRED_CODEX_MODEL}`,
    label: "GPT-6.3 Astra",
    unavailable: true,
  };
  if (models.some((model) => model.id === preferred.id)) return models;
  // Without any Astra in the live catalog there is no preference to report.
  if (!models.some((model) => /-astra$/.test(model.id))) return models;
  // A newer Astra supersedes the preference; only keep the unavailable entry
  // when 6.3 would still be the newest Astra the family has.
  const newest = latestModelVersions([preferred, ...models]);
  return newest[0] === preferred ? [preferred, ...models] : models;
}

/** Same rule for the VOO Cloud group, whose ids carry the `credits::` route. */
export function withPreferredCloudModel(models) {
  const preferred = {
    id: `${PROVIDER_ID.CREDITS}::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`,
    label: "GPT-6.3 Astra",
    unavailable: true,
  };
  if (models.some((model) => model.id === preferred.id)) return models;
  const astra = models.filter((model) => /-astra$/.test(model.id));
  if (astra.length === 0) return models;
  const newest = latestModelVersions([
    { id: VOO_CLOUD_PREFERRED_LLM_MODEL_ID },
    ...astra.map((model) => ({ id: model.id.replace(/^credits::/, "") })),
  ]);
  return newest[0]?.id === VOO_CLOUD_PREFERRED_LLM_MODEL_ID
    ? [preferred, ...models]
    : models;
}

/** CLI groups plus VOO Local Engine and the user's custom API providers. */
export function availableModelGroups(customGroups = customModelGroups()) {
  return [
    ...CLI_MODEL_GROUPS.map((group) => {
      const discovered = getDiscoveredModels(group.cliId);
      return {
        ...group,
        models:
          group.cliId === "codex" && discovered
            ? withPreferredCodexModel(discovered)
            : discovered ?? group.models,
      };
    }),
    LOCAL_ENGINE_MODEL_GROUP,
    ...customGroups,
  ];
}

function platformProviderId(cliId) {
  if (cliId === "claude") return "claude-cli";
  if (cliId === "codex") return "cli";
  if (cliId === "antigravity") return "antigravity-cli";
  return cliId;
}

function splitModelLabel(label) {
  const compact = String(label ?? "").replace(/^(?:Claude|Gemini)\s+/i, "");
  const tier = compact.match(/\s+\((XHigh|High|Medium|Low|Thinking)\)$/i);
  return {
    modelName: tier ? compact.slice(0, tier.index) : compact,
    tier: tier?.[1] ?? "",
  };
}

/** Provider mark and compact model parts for visual model-name labels. */
export function getModelDisplayParts(modelId, groups = availableModelGroups()) {
  if (!modelId)
    return {
      providerId: null,
      platformName: null,
      modelName: "Flash",
      tier: "",
    };
  const partsFor = (group, model) => ({
    providerId: platformProviderId(group.cliId),
    platformName: group.name,
    ...splitModelLabel(model.label),
  });
  // An exact entry always wins, so a provider that reuses the trial name keeps
  // its own label; only then may the bare and routed trial ids stand in for
  // each other.
  for (const group of groups) {
    const model = group.models.find((entry) => entry.id === modelId);
    if (model) return partsFor(group, model);
  }
  if (isVooTrialModel(modelId)) {
    for (const group of groups) {
      const model = group.models.find((entry) => isVooTrialModel(entry.id));
      if (model) return partsFor(group, model);
    }
    // The composer pill resolves the id without the VOO Cloud group the
    // picker builds at runtime; the trial still has one public name.
    return {
      providerId: platformProviderId(PROVIDER_ID.CREDITS),
      platformName: "VOO Cloud",
      modelName: "Test Model",
      tier: "",
    };
  }
  if (String(modelId).startsWith("api:")) {
    const [, encodedProvider, ...rest] = String(modelId).split(":");
    const providerId = encodedProvider ? decodeURIComponent(encodedProvider) : null;
    const rawModel = rest.length ? decodeURIComponent(rest.join(":")) : "";
    return {
      providerId: providerId ? platformProviderId(providerId) : null,
      platformName: providerId,
      ...splitModelLabel(rawModel || modelId),
    };
  }
  const doubleColon = String(modelId).indexOf("::");
  if (doubleColon > 0) {
    const platformId = String(modelId).slice(0, doubleColon);
    const rawModel = String(modelId).slice(doubleColon + 2);
    const platformName =
      platformId.charAt(0).toUpperCase() + platformId.slice(1);
    return {
      providerId: platformProviderId(platformId),
      platformName,
      ...splitModelLabel(rawModel),
    };
  }
  const parts = String(modelId).split(":");
  if (parts.length >= 2) {
    const platformId = parts[0];
    const platformName =
      platformId.charAt(0).toUpperCase() + platformId.slice(1);
    return {
      providerId: platformProviderId(platformId),
      platformName,
      ...splitModelLabel(parts.slice(1).join(":")),
    };
  }
  return { providerId: null, platformName: null, ...splitModelLabel(modelId) };
}

/** Plain-text compact label for contexts that cannot render provider marks. */
export function getModelDisplayLabel(modelId) {
  const { modelName, tier } = getModelDisplayParts(modelId);
  return `${modelName}${tier}`;
}

/** Group that owns a model id, or null for a model that is not in the catalog. */
export function findModelGroup(modelId, groups = availableModelGroups()) {
  if (!modelId) return null;
  for (const group of groups) {
    const model = group.models.find((entry) => entry.id === modelId);
    if (model) return { group, model };
  }
  return null;
}

/** True when the id resolves to a catalog entry the picker can display. */
export function isKnownModel(modelId, groups = availableModelGroups()) {
  return Boolean(findModelGroup(modelId, groups));
}
