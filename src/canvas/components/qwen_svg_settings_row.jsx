import { useEffect, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { getSetting } from "../../shared/settings.js";
import {
  DEFAULT_QWEN_SVG_BASE_URL,
  QWEN_SVG_ENABLED_KEY,
  getLocalQwenSvg,
  removeLocalQwenSvg,
  saveLocalQwenSvg,
  setQwenSvgEnabled,
} from "../../shared/qwen_svg_local.js";
import SettingsRow from "./settings_row.jsx";
import { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import { Switch } from "./ui/switch.jsx";

/**
 * The one write path used by the switch. Exported so the stored-setting and
 * menu-visibility behavior can be tested without a DOM renderer.
 */
export function applyQwenSvgToggle(next, setEnabled = () => {}) {
  setEnabled(Boolean(next));
  return setQwenSvgEnabled(Boolean(next));
}

/** Saves (or clears, for an empty value) the local endpoint used by the client. */
export async function saveQwenSvgEndpoint(value) {
  const baseUrl = String(value ?? "").trim();
  if (!baseUrl) {
    await removeLocalQwenSvg();
    return null;
  }
  return saveLocalQwenSvg({ baseUrl });
}

/** Experimental vector model switch and endpoint field shown in Settings → Assistant. */
export default function QwenSvgSettingsRow() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(() => getSetting(QWEN_SVG_ENABLED_KEY) === true);
  const [endpoint, setEndpoint] = useState("");
  const [savedEndpoint, setSavedEndpoint] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let live = true;
    getLocalQwenSvg()
      .then((config) => {
        if (!live) return;
        setEndpoint(config?.baseUrl ?? "");
        setSavedEndpoint(config?.baseUrl ?? "");
      })
      .catch(() => {
        // A corrupt endpoint blob is treated as unset; the call path reports it.
      });
    return () => { live = false; };
  }, []);

  const saveEndpoint = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const config = await saveQwenSvgEndpoint(endpoint);
      const base = config?.baseUrl ?? "";
      setEndpoint(base);
      setSavedEndpoint(base);
      setStatus({ tone: "ok", key: base ? "settings.assistant.qwenSvgEndpointSaved" : "settings.assistant.qwenSvgEndpointCleared" });
    } catch (error) {
      setStatus({
        tone: "error",
        key: error?.code === "invalidLocalEndpoint"
          ? "settings.assistant.qwenSvgEndpointInvalid"
          : "settings.assistant.qwenSvgEndpointFailed",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <SettingsRow
        label={t("settings.assistant.qwenSvg")}
        hint={t("settings.assistant.qwenSvgHint")}
      >
        <Switch
          testId="settings-enable-qwen-svg"
          label={t("settings.assistant.qwenSvg")}
          checked={enabled}
          onChange={(next) => void applyQwenSvgToggle(next, setEnabled)}
        />
      </SettingsRow>
      <SettingsField label={t("settings.assistant.qwenSvgEndpoint")}>
        <div className="flex items-center gap-2">
          <input
            type="url"
            inputMode="url"
            spellCheck={false}
            data-testid="settings-qwen-svg-endpoint"
            aria-label={t("settings.assistant.qwenSvgEndpoint")}
            value={endpoint}
            placeholder={DEFAULT_QWEN_SVG_BASE_URL}
            onChange={(event) => setEndpoint(event.target.value)}
            className={SETTINGS_INPUT_CLASS}
          />
          <button
            type="button"
            data-testid="settings-qwen-svg-endpoint-save"
            onClick={() => void saveEndpoint()}
            disabled={busy || endpoint.trim() === savedEndpoint}
            className="shrink-0 rounded-lg bg-[#a7ffd4] px-3.5 py-2 text-xs font-medium text-black outline-none transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {t("common.save")}
          </button>
        </div>
        <span className="text-[11px] leading-snug text-neutral-400">
          {t("settings.assistant.qwenSvgEndpointHint")}
        </span>
        {status ? (
          <span
            role={status.tone === "error" ? "alert" : "status"}
            data-testid="settings-qwen-svg-endpoint-status"
            className={status.tone === "error" ? "text-[11px] text-amber-300" : "text-[11px] text-[#a7ffd4]"}
          >
            {t(status.key)}
          </span>
        ) : null}
      </SettingsField>
    </div>
  );
}
