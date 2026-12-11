/** The Settings tab where the model list and the provider connections live. */
export const MODEL_SETTINGS_TAB = "providers";

/** Use the existing provider settings for empty catalogs and configuration errors. */
export function openAgentModelSettings() {
  globalThis.window?.dispatchEvent(new CustomEvent("voo:open-settings", { detail: { tab: MODEL_SETTINGS_TAB } }));
}
