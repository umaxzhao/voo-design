/**
 * One persisted editor preference as React state, kept in sync across the
 * settings drawer and the editor via a window event. Used by small toggles
 * whose value is read by hooks outside the settings dialog.
 */

import { useEffect, useState } from "react";
import { getSetting, setSetting } from "../shared/settings.js";

export const SETTING_CHANGED_EVENT = "voo:setting-changed";
export const EDITOR_AUTOSAVE_SETTING = "voo.editor.autoSaveDrafts";
export const VERSION_HISTORY_SETTING = "voo.editor.versionHistory";
export const AGENT_ENABLED_SETTING = "voo.agent.enabled";
export const VECTORIZE_MODE_SETTING = "voo.editor.vectorizeMode";
export const VECTORIZE_THRESHOLD_SETTING = "voo.editor.vectorizeThreshold";
export const VECTORIZE_DETAIL_SETTING = "voo.editor.vectorizeDetail";
export const VECTORIZE_THRESHOLD_DEFAULT = 192;
export const VECTORIZE_DETAIL_DEFAULT = 6;

/** Fill is the default; anything else stored in settings falls back to it. */
export function normalizeVectorizeMode(value) {
  return value === "line" ? "line" : "fill";
}

export function normalizeVectorizeThreshold(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return VECTORIZE_THRESHOLD_DEFAULT;
  return Math.min(255, Math.max(0, Math.round(number)));
}

export function normalizeVectorizeDetail(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return VECTORIZE_DETAIL_DEFAULT;
  return Math.min(10, Math.max(1, Math.round(number)));
}

/** The last Vectorize choice, persisted across editor sessions. */
export function useVectorizeMode() {
  const stored = useEditorSetting(VECTORIZE_MODE_SETTING, "fill");
  return [
    normalizeVectorizeMode(stored),
    (next) => updateEditorSetting(VECTORIZE_MODE_SETTING, normalizeVectorizeMode(next)),
  ];
}

/** Line-mode ink cutoff, persisted across editor sessions. */
export function useVectorizeThreshold() {
  const stored = useEditorSetting(VECTORIZE_THRESHOLD_SETTING, VECTORIZE_THRESHOLD_DEFAULT);
  return [
    normalizeVectorizeThreshold(stored),
    (next) => updateEditorSetting(VECTORIZE_THRESHOLD_SETTING, normalizeVectorizeThreshold(next)),
  ];
}

/** Line-mode simplification detail, persisted across editor sessions. */
export function useVectorizeDetail() {
  const stored = useEditorSetting(VECTORIZE_DETAIL_SETTING, VECTORIZE_DETAIL_DEFAULT);
  return [
    normalizeVectorizeDetail(stored),
    (next) => updateEditorSetting(VECTORIZE_DETAIL_SETTING, normalizeVectorizeDetail(next)),
  ];
}

export function isEditorAutoSaveEnabled() {
  return getSetting(EDITOR_AUTOSAVE_SETTING) !== false;
}

export function isAgentEnabled() {
  return getSetting(AGENT_ENABLED_SETTING) !== false;
}

export function setAgentEnabled(enabled) {
  return updateEditorSetting(AGENT_ENABLED_SETTING, Boolean(enabled));
}

export function useAgentEnabled() {
  return useEditorSetting(AGENT_ENABLED_SETTING, true) !== false;
}

export function updateEditorSetting(key, value) {
  setSetting(key, value);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SETTING_CHANGED_EVENT, { detail: { key, value } }),
    );
  }
  return value;
}

export function useEditorSetting(key, fallback = undefined) {
  const [value, setValue] = useState(() => {
    const stored = getSetting(key);
    return stored === undefined ? fallback : stored;
  });
  useEffect(() => {
    const onChange = (event) => {
      if (event?.detail?.key && event.detail.key !== key) return;
      const stored = getSetting(key);
      setValue(stored === undefined ? fallback : stored);
    };
    window.addEventListener?.(SETTING_CHANGED_EVENT, onChange);
    return () => window.removeEventListener?.(SETTING_CHANGED_EVENT, onChange);
  }, [key, fallback]);
  return value;
}
