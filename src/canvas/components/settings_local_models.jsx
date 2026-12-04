import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_UNLIMITED_SVG_BASE_URL,
  getLocalUnlimitedSvg,
  probeLocalUnlimitedSvg,
  removeLocalUnlimitedSvg,
  saveLocalUnlimitedSvg,
} from "../../shared/unlimited-svg-local.js";
import { useI18n } from "../use_i18n.js";
import { SELECT_TRIGGER_CLASS } from "./agent_settings_shared.js";
import EditorLocalWeights from "./editor_local_weights.jsx";
import SettingsHy3dSwift from "./settings_hy3d_swift.jsx";
import SettingsLocalEngine from "./settings_local_engine.jsx";
import FlatSelect from "./flat_select.jsx";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import { Button } from "./ui/button.jsx";
import { ToggleRow } from "./ui/switch.jsx";

const DEFAULT_MODEL = "Unlimited-SVG";
const MODEL_OPTIONS = [DEFAULT_MODEL, "baidu/Unlimited-SVG"];
const ERRORS = {
  invalidLocalEndpoint: "settings.localSvg.invalidEndpoint",
  localModelUnavailable: "settings.localSvg.unavailable",
  localModelUnauthorized: "settings.localSvg.unauthorized",
  localModelConnectionFailed: "settings.localSvg.connectionFailed",
};

function UnlimitedSvgSettings() {
  const { t } = useI18n();
  const [saved, setSaved] = useState(null);
  const [baseUrl, setBaseUrl] = useState(DEFAULT_UNLIMITED_SVG_BASE_URL);
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState("load");
  const [notice, setNotice] = useState("");
  const probe = useRef(null);

  function showConfig(config) {
    setSaved(config);
    setBaseUrl(config?.baseUrl ?? DEFAULT_UNLIMITED_SVG_BASE_URL);
    setModel(config?.model ?? DEFAULT_MODEL);
    setApiKey("");
  }

  useEffect(() => {
    let mounted = true;
    getLocalUnlimitedSvg().then((config) => {
      if (mounted) showConfig(config);
    }).catch(() => {
      if (mounted) setNotice("settings.localSvg.loadFailed");
    }).finally(() => {
      if (mounted) setBusy("");
    });
    return () => {
      mounted = false;
      probe.current?.abort();
    };
  }, []);

  async function run(action) {
    if (busy) return;
    setBusy(action);
    setNotice("");
    const options = { baseUrl, model, apiKey };
    try {
      if (action === "test") {
        const controller = new AbortController();
        probe.current = controller;
        const result = await probeLocalUnlimitedSvg({ ...options, signal: controller.signal });
        setModel(result.model);
        setNotice("settings.localSvg.connected");
      } else if (action === "save") {
        await saveLocalUnlimitedSvg(options);
        showConfig(await getLocalUnlimitedSvg());
        setNotice("settings.localSvg.saved");
      } else {
        await removeLocalUnlimitedSvg();
        showConfig(null);
        setNotice("settings.localSvg.removed");
      }
    } catch (error) {
      if (error?.name !== "AbortError") {
        setNotice(ERRORS[error?.code] ?? "settings.localSvg.operationFailed");
      }
    } finally {
      probe.current = null;
      setBusy("");
    }
  }

  const hasSavedKey = saved?.baseUrl === baseUrl.trim() && saved.hasApiKey;
  const keyPlaceholder = hasSavedKey && apiKey !== null ? t("settings.localSvg.storedKey") : "";
  const message = notice || (saved ? "settings.localSvg.configured" : "settings.localSvg.unconfigured");

  return (
    <SettingsSection title="Unlimited-SVG" hint={t("settings.localSvg.usage")} testId="unlimited-svg-settings">
      <p className="text-xs text-neutral-400">
        {t("settings.localSvg.startHint")}{" "}
        <a className="text-neutral-200 underline underline-offset-2" href="https://github.com/baidu/Unlimited-SVG#vllm" target="_blank" rel="noreferrer">
          {t("settings.localSvg.setupGuide")}
        </a>
      </p>
      <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void run("save"); }}>
        <SettingsField label={t("settings.localSvg.endpoint")}>
          <input
            className={SETTINGS_INPUT_CLASS} type="url" autoComplete="off" spellCheck={false} required
            value={baseUrl} disabled={Boolean(busy)} placeholder={DEFAULT_UNLIMITED_SVG_BASE_URL}
            onChange={(event) => { setBaseUrl(event.target.value); setApiKey(""); setNotice(""); }}
          />
        </SettingsField>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 text-xs text-neutral-400">
            <span>{t("settings.localSvg.model")}</span>
            <FlatSelect
              label={t("settings.localSvg.model")} options={MODEL_OPTIONS}
              value={model} disabled={Boolean(busy)} triggerClassName={SELECT_TRIGGER_CLASS} widthClass="w-full"
              onChange={(value) => { setModel(value); setNotice(""); }}
            />
          </div>
          <div>
            <SettingsField label={t("settings.localSvg.apiKey")}>
              <input
                className={SETTINGS_INPUT_CLASS} type="password" autoComplete="new-password" spellCheck={false}
                disabled={Boolean(busy)} value={apiKey ?? ""} placeholder={keyPlaceholder}
                onChange={(event) => { setApiKey(event.target.value); setNotice(""); }}
              />
            </SettingsField>
            {hasSavedKey && (
              <ToggleRow
                label={t("settings.localSvg.clearKey")}
                className="mt-2"
                disabled={Boolean(busy)}
                checked={apiKey === null}
                onChange={(clear) => { setApiKey(clear ? null : ""); setNotice(""); }}
              />
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="lg" variant="primary" disabled={Boolean(busy) || !baseUrl.trim()}>{t("common.save")}</Button>
          <Button size="lg" disabled={Boolean(busy) || !baseUrl.trim()} onClick={() => run("test")}>
            {t(busy === "test" ? "settings.localSvg.testing" : "settings.localSvg.test")}
          </Button>
          {saved && <Button size="lg" variant="ghost" disabled={Boolean(busy)} onClick={() => run("remove")}>{t("settings.localSvg.remove")}</Button>}
        </div>
        <p role="status" className="text-xs text-neutral-300">{t(busy === "load" ? "settings.localSvg.loading" : message, { model })}</p>
      </form>
    </SettingsSection>
  );
}

export default function SettingsLocalModels() {
  return (
    <>
      <SettingsLocalEngine />
      <SettingsHy3dSwift />
      <UnlimitedSvgSettings />
      <EditorLocalWeights />
    </>
  );
}
