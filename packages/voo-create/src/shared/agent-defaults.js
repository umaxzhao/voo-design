/** Shared defaults for the main agent and Design Editor generation. */
export const DEFAULT_CODEX_MODEL = "gpt-6-astra";
export const DEFAULT_AGENT_MODEL = "claude:claude-opus-5-5";
export const DEFAULT_IMAGE_PLATFORM = "chatgpt";

export const CODEX_MODELS = [
  { id: DEFAULT_CODEX_MODEL, label: "GPT-6 Astra" },
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol" },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
  { id: "gpt-6-luna", label: "GPT-6 Luna" },
];

/** The next Astra is preferred only when the installed CLI advertises it. */
export const PREFERRED_CODEX_MODEL = "gpt-6.3-astra";

function bareModelId(id) {
  return String(id ?? "").replace(/^codex:/i, "");
}

/**
 * Resolve the Codex model without inventing availability.
 *
 * An explicit saved choice always wins. With a live model list, the preferred
 * Astra is selected only when it is actually present; otherwise the existing
 * default is kept and `state` reports that the preference is unavailable. With
 * no model list (offline), nothing is claimed about availability.
 *
 * @param {{ availableIds?: string[]|null, explicitModel?: string }} [options]
 * @returns {{ modelId: string, state: "explicit"|"preferred"|"unavailable"|"offline", preferredModelId: string, preferredAvailable: boolean|null }}
 */
export function resolveCodexModelPreference({ availableIds, explicitModel } = {}) {
  const explicit = explicitModel ? bareModelId(explicitModel) : "";
  const ids = Array.isArray(availableIds)
    ? new Set(availableIds.map(bareModelId))
    : null;
  const preferredAvailable = ids ? ids.has(PREFERRED_CODEX_MODEL) : null;
  if (explicit) {
    return {
      modelId: explicit,
      state: "explicit",
      preferredModelId: PREFERRED_CODEX_MODEL,
      preferredAvailable,
    };
  }
  if (!ids) {
    return {
      modelId: DEFAULT_CODEX_MODEL,
      state: "offline",
      preferredModelId: PREFERRED_CODEX_MODEL,
      preferredAvailable,
    };
  }
  if (preferredAvailable) {
    return {
      modelId: PREFERRED_CODEX_MODEL,
      state: "preferred",
      preferredModelId: PREFERRED_CODEX_MODEL,
      preferredAvailable,
    };
  }
  return {
    modelId: DEFAULT_CODEX_MODEL,
    state: "unavailable",
    preferredModelId: PREFERRED_CODEX_MODEL,
    preferredAvailable,
  };
}

/** One pinned current model per Claude family for predictable selection. */
export const CLAUDE_MODELS = [
  { id: "claude-opus-5-5", label: "Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
  { id: "claude-fable-5-1", label: "Fable 5.1" },
];

/** Keep every capability tier for the newest version of each known model family. */
export function latestModelVersions(models) {
  const parsed = models.map((model) => ({
    model,
    version: parseModelVersion(model.id),
  }));
  const newestByFamily = new Map();
  for (const { version } of parsed) {
    if (!version) continue;
    const current = newestByFamily.get(version.family);
    if (!current || compareVersion(version.parts, current) > 0) {
      newestByFamily.set(version.family, version.parts);
    }
  }
  return parsed
    .filter(({ version }) => {
      if (!version) return true;
      return compareVersion(version.parts, newestByFamily.get(version.family)) === 0;
    })
    .map(({ model }) => model);
}

function parseModelVersion(id) {
  const modelId = String(id ?? "").replace(
    /^(?:claude|codex|antigravity):/i,
    "",
  );
  const codex = /^gpt-(\d+)(?:\.(\d+))?-(astra|sol|terra|luna)(?:-|$)/i.exec(
    modelId,
  );
  if (codex) {
    return {
      family: `gpt-${codex[3].toLowerCase()}`,
      parts: [Number(codex[1]), Number(codex[2] ?? 0)],
    };
  }
  const claude = /^claude-(opus|sonnet|haiku|fable)-(\d+)-(\d+)(?:-(?:high|medium|low|thinking))?$/i.exec(
    modelId,
  );
  if (claude) {
    return {
      family: `claude-${claude[1].toLowerCase()}`,
      parts: [Number(claude[2]), Number(claude[3])],
    };
  }
  const legacyClaude = /^claude-(\d+)-(\d+)-(opus|sonnet|haiku|fable)$/i.exec(
    modelId,
  );
  if (legacyClaude) {
    return {
      family: `claude-${legacyClaude[3].toLowerCase()}`,
      parts: [Number(legacyClaude[1]), Number(legacyClaude[2])],
    };
  }
  const gemini = /^gemini-(\d+)\.(\d+)-([a-z0-9-]+?)(?:-(?:high|medium|low))?$/i.exec(
    modelId,
  );
  if (gemini) {
    return {
      family: `gemini-${gemini[3].toLowerCase()}`,
      parts: [Number(gemini[1]), Number(gemini[2])],
    };
  }
  return null;
}

function compareVersion(left, right) {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
