import { useI18n } from "../use_i18n.js";
import { setLocale } from "../../shared/i18n.js";
import SettingsSection from "./settings_section.jsx";
import SettingsRow from "./settings_row.jsx";

// Language names are shown in their own language so they stay recognisable.
const LANGUAGES = [
  { code: "zh", label: "简体中文" },
  { code: "en", label: "English" },
];

/** Interface language as a row: label on the left, a two-option segmented switch on the right. */
export function LanguageRow() {
  const { t, locale } = useI18n();
  return (
    <SettingsRow label={t("settings.language")} hint={t("settings.languageHint")}>
      <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] p-1">
        {LANGUAGES.map(({ code, label }) => (
          <button
            key={code}
            type="button"
            aria-pressed={locale === code}
            onClick={() => setLocale(code)}
            className={`min-h-7 rounded-lg px-3 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              locale === code
                ? "bg-white/[0.12] font-medium text-neutral-100"
                : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </SettingsRow>
  );
}

/** Standalone language section preserved for direct callers. */
export default function LanguageSection() {
  const { t } = useI18n();
  return (
    <SettingsSection title={t("settings.generalPreferences")} hint={t("settings.languageHint")}>
      <LanguageRow />
    </SettingsSection>
  );
}
