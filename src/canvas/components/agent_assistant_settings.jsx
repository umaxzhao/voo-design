import { useState } from "react";
import { Check } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { setSetting } from "../../shared/settings.js";
import { getDesignBots } from "../../shared/agent_persona.js";
import { AGENT_DEFAULTS, AGENT_SETTING, IMAGE_SIZE_PRESETS } from "../agent/agent-settings.js";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import SettingsRow from "./settings_row.jsx";
import { Switch } from "./ui/switch.jsx";
import FlatSelect from "./flat_select.jsx";
import { SELECT_TRIGGER_CLASS, readSetting } from "./agent_settings_shared.js";
import DesignBotAvatar from "./agent-panel/design_bot_avatar.jsx";
import { useActiveDesignBot, useDockDesignBots } from "./agent-panel/use_active_design_bot.js";

const MIN_STEPS = 4;
const MAX_STEPS = 128;

/** The Assistant tab: confirm before image, selection, image size, max steps and style note. */
export default function AgentAssistantSettings() {
  const { t } = useI18n();
  const [activeBot, selectBot] = useActiveDesignBot();
  const [dockBots, toggleDockBot] = useDockDesignBots();
  const rosterBots = getDesignBots("menu");
  const dockedIds = new Set(dockBots.map((bot) => bot.id));
  const [confirmBeforeImage, setConfirmBeforeImage] = useState(() =>
    readSetting(AGENT_SETTING.CONFIRM_BEFORE_IMAGE, AGENT_DEFAULTS.confirmBeforeImage),
  );
  const [useSelection, setUseSelection] = useState(() =>
    readSetting(AGENT_SETTING.USE_SELECTION_BY_DEFAULT, AGENT_DEFAULTS.useSelectionByDefault),
  );
  const [imageSize, setImageSize] = useState(() =>
    readSetting(AGENT_SETTING.DEFAULT_IMAGE_SIZE, AGENT_DEFAULTS.defaultImageSize),
  );
  const [maxStepsDraft, setMaxStepsDraft] = useState(() =>
    String(readSetting(AGENT_SETTING.MAX_STEPS, AGENT_DEFAULTS.maxSteps)),
  );
  const [styleNote, setStyleNote] = useState(() =>
    readSetting(AGENT_SETTING.STYLE_NOTE, AGENT_DEFAULTS.styleNote),
  );

  const save = (key, value) => setSetting(key, value);

  const toggle = (key, value, setValue) => {
    setValue(value);
    save(key, value);
  };

  const commitMaxSteps = (raw) => {
    const parsed = Number.parseInt(raw, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.min(MAX_STEPS, Math.max(MIN_STEPS, parsed))
      : AGENT_DEFAULTS.maxSteps;
    setMaxStepsDraft(String(clamped));
    save(AGENT_SETTING.MAX_STEPS, clamped);
  };

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title={t("settings.bot.sectionTitle")} hint={t("settings.bot.dockBotsHint")}>
        <div className="flex flex-col gap-4" data-testid="settings-bot-section">
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-neutral-300">{t("settings.bot.defaultBot")}</span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {rosterBots.map((bot) => {
                const isSelected = activeBot?.id === bot.id;
                return (
                  <button
                    key={bot.id}
                    type="button"
                    aria-pressed={isSelected}
                    data-testid={`settings-default-bot-${bot.id}`}
                    onClick={() => selectBot(bot.id)}
                    className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      isSelected
                        ? "bg-white/[0.1] text-white"
                        : "bg-white/[0.03] text-neutral-300 hover:bg-white/[0.07]"
                    }`}
                  >
                    <DesignBotAvatar bot={bot} size={24} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium">{bot.bot.codename}</div>
                      <div className="truncate text-[10px] text-neutral-400">{t(bot.bot.roleKey)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-neutral-300">{t("settings.bot.dockBots")}</span>
              <span className="text-[10px] font-mono text-neutral-400">
                {dockBots.length}/{rosterBots.length}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {rosterBots.map((bot) => {
                const pinned = dockedIds.has(bot.id);
                const onlyOne = pinned && dockBots.length <= 1;
                return (
                  <button
                    key={bot.id}
                    type="button"
                    aria-pressed={pinned}
                    disabled={onlyOne}
                    data-testid={`settings-dock-bot-${bot.id}`}
                    onClick={() => toggleDockBot(bot.id)}
                    className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] transition-colors ${
                      pinned
                        ? "bg-white/[0.1] text-white"
                        : "bg-white/[0.03] text-neutral-400 hover:bg-white/[0.07] hover:text-neutral-200"
                    } ${onlyOne ? "cursor-default" : "cursor-pointer"}`}
                  >
                    <DesignBotAvatar bot={bot} size={18} />
                    <span className="font-medium">{bot.bot.codename}</span>
                    {pinned && <Check size={12} strokeWidth={2} className="text-neutral-200" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title={t("settings.assistant.title")} hint={t("settings.assistant.hint")}>
      <div className="flex flex-col divide-y divide-white/[0.06]">
        <div className="pb-2">
          <SettingsRow label={t("settings.assistant.confirmBeforeImage")}>
            <Switch
              label={t("settings.assistant.confirmBeforeImage")}
              checked={confirmBeforeImage}
              onChange={(next) => toggle(AGENT_SETTING.CONFIRM_BEFORE_IMAGE, next, setConfirmBeforeImage)}
            />
          </SettingsRow>
        </div>

        <div className="py-2">
          <SettingsRow label={t("settings.assistant.useSelection")}>
            <Switch
              label={t("settings.assistant.useSelection")}
              checked={useSelection}
              onChange={(next) => toggle(AGENT_SETTING.USE_SELECTION_BY_DEFAULT, next, setUseSelection)}
            />
          </SettingsRow>
        </div>

        <div className="py-2">
          <SettingsRow label={t("settings.assistant.imageSize")}>
            <div className="w-40">
              <FlatSelect
                label={t("settings.assistant.imageSize")}
                value={imageSize}
                onChange={(next) => {
                  setImageSize(next);
                  save(AGENT_SETTING.DEFAULT_IMAGE_SIZE, next);
                }}
                options={IMAGE_SIZE_PRESETS.map((size) => ({ value: size, label: size }))}
                className="w-full"
                triggerClassName={SELECT_TRIGGER_CLASS}
                widthClass="w-full"
              />
            </div>
          </SettingsRow>
        </div>

        <div className="py-2">
          <SettingsRow label={`${t("settings.assistant.maxSteps")} (${MIN_STEPS}–${MAX_STEPS})`}>
            <input
              type="number"
              aria-label={t("settings.assistant.maxSteps")}
              min={MIN_STEPS}
              max={MAX_STEPS}
              value={maxStepsDraft}
              onChange={(event) => {
                const raw = event.target.value;
                setMaxStepsDraft(raw);
                const parsed = Number.parseInt(raw, 10);
                if (Number.isFinite(parsed) && parsed >= MIN_STEPS && parsed <= MAX_STEPS) {
                  save(AGENT_SETTING.MAX_STEPS, parsed);
                }
              }}
              onBlur={() => commitMaxSteps(maxStepsDraft)}
              className={`${SETTINGS_INPUT_CLASS} !w-24`}
            />
          </SettingsRow>
        </div>

        <div className="pt-3">
          <SettingsField label={t("settings.assistant.styleNote")}>
            <textarea
              rows={2}
              value={styleNote}
              placeholder={t("settings.assistant.styleNotePlaceholder")}
              onChange={(event) => {
                const next = event.target.value;
                setStyleNote(next);
                save(AGENT_SETTING.STYLE_NOTE, next.trim());
              }}
              onBlur={() => save(AGENT_SETTING.STYLE_NOTE, styleNote.trim())}
              className={SETTINGS_INPUT_CLASS}
            />
          </SettingsField>
        </div>
      </div>
    </SettingsSection>
    </div>
  );
}
