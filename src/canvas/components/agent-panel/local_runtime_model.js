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

/** The `local::` model id to show: loaded engine model, then planned, then request. */
export function resolveEffectiveLocalModel({
  requestedModelId,
  loadedModelId = null,
  plannedModelId = null,
} = {}) {
  const requested = String(requestedModelId ?? "");
  if (!requested.startsWith("local::")) return null;
  const resolved = loadedModelId || plannedModelId;
  return resolved ? `local::${resolved}` : requested;
}

/** Model id from the engine's /models/planned response, if it resolved one. */
export function plannedLocalLlmModelId(plan) {
  return plan?.ok && plan?.modelId ? plan.modelId : null;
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

/**
 * True while a local turn is in flight but no LLM has finished loading yet:
 * the cold-start window the composer should label instead of saying "Working".
 */
export function isLocalModelLoading({ busy = false, modelId = null, loadedModelId = null } = {}) {
  return (
    Boolean(busy) &&
    String(modelId ?? "").startsWith("local::") &&
    !loadedModelId
  );
}

/**
 * Poll cadence for the local runtime: fast while a turn waits for the model to
 * load, slow once it is warm or idle. The fast interval bounds how long the
 * loading label can outlive the actual load.
 */
export function nextLocalModelPollMs({
  busy = false,
  loadedModelId = null,
  loadingPollMs = 500,
  idlePollMs = 4000,
} = {}) {
  return busy && !loadedModelId ? loadingPollMs : idlePollMs;
}
