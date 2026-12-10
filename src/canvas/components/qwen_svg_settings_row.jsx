import { useState } from "react";
import { useI18n } from "../use_i18n.js";
import { getSetting } from "../../shared/settings.js";
import { QWEN_SVG_ENABLED_KEY, setQwenSvgEnabled } from "../../shared/qwen_svg_local.js";
import SettingsRow from "./settings_row.jsx";
import { Switch } from "./ui/switch.jsx";

/**
 * The one write path used by the switch. Exported so the stored-setting and
 * menu-visibility behavior can be tested without a DOM renderer.
 */
export function applyQwenSvgToggle(next, setEnabled = () => {}) {
  setEnabled(Boolean(next));
  return setQwenSvgEnabled(Boolean(next));
}

/** Experimental vector model switch shown in Settings → Assistant. */
export default function QwenSvgSettingsRow() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(() => getSetting(QWEN_SVG_ENABLED_KEY) === true);
  return (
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
  );
}
