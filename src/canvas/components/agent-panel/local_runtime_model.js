import { supportsVision } from "../../../shared/providers.js";

/**
 * Pure decisions behind the agent composer's model label and image input.
 *
 * The local engine may run a different model than the one requested (for
 * example the 2.5 GB Qwen3-4B when a 31 GB Qwen 4 35B cannot fit in memory).
 * The composer should name what is actually running, and a text-only model
 * must not accept images that would be silently dropped.
 */

/** LLM id reported by the local engine `/health` memory snapshot, if any. */
export function loadedLocalLlmModelId(health) {
  const loaded = health?.memory?.loadedModels;
  if (!Array.isArray(loaded)) return null;
  const llm = loaded.find((entry) => entry?.capability === "llm" && entry?.modelId);
  return llm?.modelId ?? null;
}

/** The `local::` model id to show: the running engine model wins over the request. */
export function resolveRunningLocalModel(requestedModelId, loadedModelId) {
  if (!String(requestedModelId ?? "").startsWith("local::")) return null;
  if (!loadedModelId) return null;
  return `local::${loadedModelId}`;
}

/**
 * Whether the composer may attach images. Only local models are gated here:
 * a cloud model keeps its existing behaviour.
 */
export function localImageInputState(modelId) {
  const id = String(modelId ?? "");
  if (!id.startsWith("local::")) return { supported: true, messageKey: "" };
  if (supportsVision(id)) return { supported: true, messageKey: "" };
  return { supported: false, messageKey: "agent.panel.imageInputUnsupported" };
}
