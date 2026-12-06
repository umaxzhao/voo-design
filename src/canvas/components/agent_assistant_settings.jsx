import { useState } from "react";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { setSetting } from "../../shared/settings.js";
import {
  BOT_COLORS,
  BOT_EYE_STYLES,
  BOT_SHAPES,
  deleteCustomDesignBot,
  getDesignBotRole,
  saveCustomDesignBot,
} from "../../shared/agent_persona.js";
import { AGENT_DEFAULTS, AGENT_SETTING, IMAGE_SIZE_PRESETS } from "../agent/agent-settings.js";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import SettingsRow from "./settings_row.jsx";
import { Switch } from "./ui/switch.jsx";
import FlatSelect from "./flat_select.jsx";
import { SELECT_TRIGGER_CLASS, readSetting } from "./agent_settings_shared.js";
import DesignBotAvatar from "./agent-panel/design_bot_avatar.jsx";
import {
  useActiveDesignBot,
  useDesignBotRoster,
  useDockDesignBots,
} from "./agent-panel/use_active_design_bot.js";

const MIN_STEPS = 4;
const MAX_STEPS = 128;

const EMPTY_BOT_DRAFT = {
  id: "",
  codename: "",
  role: "",
  instructions: "",
  shape: "squircle",
  color: BOT_COLORS[0],
  eyeStyle: "round",
};

/** The Assistant tab: confirm before image, selection, image size, max steps and style note. */
export default function AgentAssistantSettings() {
  const { t } = useI18n();
  const [activeBot, selectBot] = useActiveDesignBot();
  const [dockBots, toggleDockBot] = useDockDesignBots();
  const rosterBots = useDesignBotRoster("menu");
  const dockedIds = new Set(dockBots.map((bot) => bot.id));
  const [botDraft, setBotDraft] = useState(null);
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

  const handleSaveCustomBot = (event) => {
    event.preventDefault();
    if (!botDraft?.codename?.trim()) return;
    const saved = saveCustomDesignBot(botDraft);
    if (saved) {
      selectBot(saved.id);
      setBotDraft(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4" data-testid="settings-bot-section">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-neutral-200">{t("settings.bot.defaultBot")}</span>
            {!botDraft && (
              <button
                type="button"
                data-testid="settings-add-custom-bot"
                onClick={() => setBotDraft({ ...EMPTY_BOT_DRAFT })}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-[11px] font-medium text-neutral-200 outline-none transition-colors hover:bg-white/[0.12] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
              >
                <Plus size={12} strokeWidth={1.8} aria-hidden="true" />
                <span>{t("settings.bot.addCustom")}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {rosterBots.map((bot) => {
              const isSelected = activeBot?.id === bot.id;
              return (
                <div
                  key={bot.id}
                  className={`group relative flex items-center gap-2 rounded-xl transition-colors ${
                    isSelected
                      ? "bg-white/[0.1] text-white"
                      : "bg-white/[0.04] text-neutral-300 hover:bg-white/[0.08]"
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    data-testid={`settings-default-bot-${bot.id}`}
                    onClick={() => selectBot(bot.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                  >
                    <DesignBotAvatar bot={bot} size={24} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium">{bot.bot.codename}</div>
                      <div className="truncate text-[10px] text-neutral-400">
                        {getDesignBotRole(bot, t)}
                      </div>
                    </div>
                  </button>
                  {bot.isCustom && (
                    <div className="flex shrink-0 items-center gap-0.5 pr-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        aria-label={t("settings.bot.edit")}
                        title={t("settings.bot.edit")}
                        data-testid={`settings-edit-bot-${bot.id}`}
                        onClick={() =>
                          setBotDraft({
                            id: bot.id,
                            codename: bot.bot.codename,
                            role: bot.bot.role || "",
                            instructions: bot.instructions || "",
                            shape: bot.bot.shape || "squircle",
                            color: bot.bot.color || BOT_COLORS[0],
                            eyeStyle: bot.bot.eyeStyle || "round",
                          })
                        }
                        className="flex size-6 items-center justify-center rounded-md text-neutral-400 hover:bg-white/[0.1] hover:text-neutral-100"
                      >
                        <Pencil size={11} strokeWidth={1.6} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("settings.bot.delete")}
                        title={t("settings.bot.delete")}
                        data-testid={`settings-delete-bot-${bot.id}`}
                        onClick={() => {
                          deleteCustomDesignBot(bot.id);
                          if (botDraft?.id === bot.id) setBotDraft(null);
                        }}
                        className="flex size-6 items-center justify-center rounded-md text-neutral-400 hover:bg-white/[0.1] hover:text-rose-400"
                      >
                        <Trash2 size={11} strokeWidth={1.6} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {botDraft && (
          <form
            data-testid="settings-custom-bot-form"
            onSubmit={handleSaveCustomBot}
            className="flex flex-col gap-3 rounded-2xl bg-white/[0.04] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <DesignBotAvatar
                  bot={{
                    bot: {
                      shape: botDraft.shape,
                      color: botDraft.color,
                      eyeStyle: botDraft.eyeStyle,
                      eyeColor: botDraft.color === "#E5E7EB" || botDraft.color === "#FACC15" ? "#171717" : "#FFFFFF",
                    },
                  }}
                  size={28}
                />
                <span className="text-xs font-medium text-neutral-100">
                  {botDraft.id ? t("settings.bot.editCustomTitle") : t("settings.bot.customTitle")}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {BOT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    onClick={() => setBotDraft((prev) => ({ ...prev, color: hex }))}
                    className={`size-4 rounded-full outline-none transition-transform ${
                      botDraft.color === hex ? "scale-110 ring-2 ring-white" : "opacity-75 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {BOT_SHAPES.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  onClick={() => setBotDraft((prev) => ({ ...prev, shape }))}
                  className={`rounded-md px-2 py-1 text-[10px] capitalize transition-colors ${
                    botDraft.shape === shape
                      ? "bg-white/[0.14] text-white"
                      : "bg-white/[0.04] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {shape}
                </button>
              ))}
              <span className="mx-1 h-3 w-px bg-white/10" aria-hidden="true" />
              {BOT_EYE_STYLES.map((eyeStyle) => (
                <button
                  key={eyeStyle}
                  type="button"
                  onClick={() => setBotDraft((prev) => ({ ...prev, eyeStyle }))}
                  className={`rounded-md px-2 py-1 text-[10px] capitalize transition-colors ${
                    botDraft.eyeStyle === eyeStyle
                      ? "bg-white/[0.14] text-white"
                      : "bg-white/[0.04] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {eyeStyle}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <SettingsField label={t("settings.bot.nameLabel")}>
                <input
                  type="text"
                  required
                  value={botDraft.codename}
                  onChange={(e) => setBotDraft((prev) => ({ ...prev, codename: e.target.value }))}
                  placeholder={t("settings.bot.namePlaceholder")}
                  className={SETTINGS_INPUT_CLASS}
                />
              </SettingsField>
              <SettingsField label={t("settings.bot.roleLabel")}>
                <input
                  type="text"
                  value={botDraft.role}
                  onChange={(e) => setBotDraft((prev) => ({ ...prev, role: e.target.value }))}
                  placeholder={t("settings.bot.rolePlaceholder")}
                  className={SETTINGS_INPUT_CLASS}
                />
              </SettingsField>
            </div>

            <SettingsField label={t("settings.bot.instructionsLabel")}>
              <textarea
                rows={3}
                value={botDraft.instructions}
                onChange={(e) => setBotDraft((prev) => ({ ...prev, instructions: e.target.value }))}
                placeholder={t("settings.bot.instructionsPlaceholder")}
                className={SETTINGS_INPUT_CLASS}
              />
            </SettingsField>

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setBotDraft(null)}
                className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs text-neutral-300 outline-none transition-colors hover:bg-white/[0.12]"
              >
                {t("settings.bot.cancel")}
              </button>
              <button
                type="submit"
                disabled={!botDraft.codename.trim()}
                className="rounded-lg bg-[#a7ffd4] px-3.5 py-1.5 text-xs font-medium text-black outline-none transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {t("settings.bot.save")}
              </button>
            </div>
          </form>
        )}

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
                      : "bg-white/[0.04] text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-200"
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
