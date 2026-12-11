/**
 * Per-Design-Bot agent model selection.
 *
 * `agent.modelByBot` is a JSON map `{ [botId]: modelId }`. `agent.model`
 * stays the global default for bots without an entry and for consumers that
 * run outside the agent panel (onboarding, MCP, CLI helpers).
 */
import { getSetting, getSettingAsync, setSetting } from "../../shared/settings.js";
import { getActiveDesignBot } from "../../shared/agent_persona.js";
import { AGENT_SETTING } from "./agent-settings.js";
import { DEFAULT_AGENT_MODEL } from "../../shared/agent-defaults.js";

function botIdOrDefault(botId) {
  if (typeof botId === "string" && botId.trim()) return botId;
  return getActiveDesignBot()?.id ?? "general";
}

/** The stored map, tolerating both an object and its JSON mirror. */
export function readModelByBot() {
  const raw = getSetting(AGENT_SETTING.MODEL_BY_BOT);
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

/** Model for one bot: its own entry, else the global default. */
export function getModelForBot(botId, { globalDefault = getSetting(AGENT_SETTING.MODEL) } = {}) {
  const id = botIdOrDefault(botId);
  const model = readModelByBot()[id];
  if (typeof model === "string" && model) return model;
  return globalDefault || DEFAULT_AGENT_MODEL;
}

/** Authoritative variant for callers that already await settings hydration. */
export async function getModelForBotAsync(botId) {
  const globalDefault = await getSettingAsync(AGENT_SETTING.MODEL);
  return getModelForBot(botId, { globalDefault });
}

/** Persists one bot's model and mirrors it to the global default. */
export async function setModelForBot(botId, modelId) {
  const id = botIdOrDefault(botId);
  if (typeof modelId !== "string" || !modelId) return null;
  const next = { ...readModelByBot(), [id]: modelId };
  // Both caches update synchronously; callers may read them before we resolve.
  const writes = [
    setSetting(AGENT_SETTING.MODEL_BY_BOT, next),
    setSetting(AGENT_SETTING.MODEL, modelId),
  ];
  await Promise.all(writes);
  return modelId;
}

/** Convenience wrappers for surfaces that act on the currently selected bot. */
export function getActiveBotModel() {
  return getModelForBot(getActiveDesignBot()?.id);
}

export function getActiveBotModelAsync() {
  return getModelForBotAsync(getActiveDesignBot()?.id);
}

export function setActiveBotModel(modelId) {
  return setModelForBot(getActiveDesignBot()?.id, modelId);
}
