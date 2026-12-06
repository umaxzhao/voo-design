import { useId, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Compass,
  ExternalLink,
  Gem,
  Layers,
  LayoutGrid,
  MonitorSmartphone,
  Plus,
  Presentation,
  ScanEye,
  ShieldBan,
  Sparkles,
  Wind,
} from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { getSetting, setSetting } from "../../shared/settings.js";
import {
  AGENT_SKILLS_KEY,
  DESIGN_SKILL_PRESETS,
  parseSkillMarkdown,
  resolveAgentSkills,
  validateAgentSkills,
} from "../../shared/agent_skills.js";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import { resolveTheSvgUrl, TheSvgIcon } from "./thesvg_icon.jsx";
import { Switch } from "./ui/switch.jsx";

const BRAND_ICON_BADGE_CLASSES = {
  anthropic: "bg-[#D97757]/18 text-[#F29B7B]",
  vercel: "bg-black text-white",
  shadcn: "bg-black text-white",
  apple: "bg-black text-white",
  motion: "bg-black text-white",
};

const ACCENT_BADGE_CLASSES = {
  coral: "bg-[#D97757]/18 text-[#F29B7B]",
  indigo: "bg-indigo-500/15 text-indigo-300",
  zinc: "bg-black text-white",
  slate: "bg-black text-white",
  sky: "bg-sky-500/15 text-sky-300",
  amber: "bg-amber-500/15 text-amber-300",
  rose: "bg-rose-500/15 text-rose-300",
  emerald: "bg-emerald-500/15 text-emerald-300",
  violet: "bg-violet-500/15 text-violet-300",
  blue: "bg-blue-500/15 text-blue-300",
  cyan: "bg-cyan-500/15 text-cyan-300",
  lime: "bg-lime-500/15 text-lime-300",
  teal: "bg-teal-500/15 text-teal-300",
  orange: "bg-orange-500/15 text-orange-300",
};

const PRESET_SKILL_ICONS = {
  anthropic: Sparkles,
  emil: Compass,
  motion: Wind,
  shield: ShieldBan,
  taste: Gem,
  stage: Presentation,
  betterui: LayoutGrid,
  review: ScanEye,
  adapt: MonitorSmartphone,
  library: BookOpen,
  shadows: Layers,
};

function SkillBrandGlyph({ icon, name = "" }) {
  const Icon = PRESET_SKILL_ICONS[icon] ?? Sparkles;
  const brand = resolveTheSvgUrl(icon) ? icon : name || icon;
  return (
    <TheSvgIcon
      brand={brand}
      size={15}
      fallback={<Icon size={14} strokeWidth={1.7} aria-hidden="true" />}
    />
  );
}

const LINK_BUTTON_CLASS =
  "self-start rounded-md px-1 py-1 text-xs text-neutral-200 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";
const SECONDARY_BTN_CLASS =
  "min-h-8 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";

function makeSkillId(name) {
  const slug = String(name || "skill")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `${slug || "skill"}-${Date.now().toString(36)}`;
}

export default function AgentSkillsSettings() {
  const { t } = useI18n();
  const formId = useId();
  const fileInputRef = useRef(null);
  const [skills, setSkills] = useState(() => resolveAgentSkills(getSetting(AGENT_SKILLS_KEY)));
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState(false);

  const save = (next) => {
    const validated = validateAgentSkills(next);
    setSetting(AGENT_SKILLS_KEY, validated);
    setSkills(validated);
  };

  const handleAdd = (event) => {
    event.preventDefault();
    try {
      save([
        ...skills,
        {
          id: makeSkillId(name),
          name: name.trim(),
          description: description.trim(),
          content: content.trim(),
          enabled: true,
        },
      ]);
      setName("");
      setDescription("");
      setContent("");
      setError(false);
      setFormOpen(false);
    } catch {
      setError(true);
    }
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSkillMarkdown(text, file.name);
      save([
        ...skills,
        {
          id: makeSkillId(parsed.name),
          ...parsed,
          enabled: true,
        },
      ]);
      setError(false);
    } catch {
      setError(true);
    }
  };

  const handleToggle = (id, enabled) => {
    save(skills.map((item) => (item.id === id ? { ...item, enabled } : item)));
  };

  const handleRemove = (id) => {
    save(skills.filter((item) => item.id !== id));
  };

  const presetIds = new Set(DESIGN_SKILL_PRESETS.map((preset) => preset.id));
  const enabledPresetIds = new Set(
    skills
      .filter((item) => presetIds.has(item.id) && item.enabled !== false)
      .map((item) => item.id),
  );
  const customSkills = skills.filter((item) => !presetIds.has(item.id));

  const togglePreset = (preset) => {
    const existing = skills.find((item) => item.id === preset.id);
    if (existing) {
      save(skills.filter((item) => item.id !== preset.id));
      return;
    }
    try {
      save([
        ...skills,
        {
          id: preset.id,
          name: preset.name,
          description: t(preset.descriptionKey),
          content: preset.content,
          enabled: true,
        },
      ]);
      setError(false);
    } catch {
      setError(true);
    }
  };

  return (
    <SettingsSection title={t("agent.skills.title")} hint={t("agent.skills.hint")} flush>
      <div
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        data-testid="agent-skills-presets"
      >
        {DESIGN_SKILL_PRESETS.map((preset) => {
          const active = enabledPresetIds.has(preset.id);
          const badgeClass =
            preset.id === "preset-google-stitch"
              ? "bg-black text-white"
              : BRAND_ICON_BADGE_CLASSES[preset.icon] ??
                ACCENT_BADGE_CLASSES[preset.accent] ??
                "bg-black text-neutral-200";
          return (
            <div
              key={preset.id}
              data-testid={`agent-skill-preset-${preset.id}`}
              className={`flex items-start justify-between gap-2.5 rounded-2xl px-3.5 py-3 transition-colors ${
                active ? "bg-white/[0.08]" : "bg-neutral-900"
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl ${badgeClass}`}
                >
                  <SkillBrandGlyph icon={preset.icon} name={preset.name} />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-neutral-100">
                      {preset.name}
                    </span>
                    {preset.sourceUrl ? (
                      <a
                        href={preset.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={preset.author || preset.name}
                        aria-label={`${preset.name} (${preset.author || "source"})`}
                        data-testid={`agent-skill-preset-link-${preset.id}`}
                        className="inline-flex shrink-0 items-center text-neutral-500 transition-colors hover:text-neutral-200"
                      >
                        <ExternalLink size={11} strokeWidth={1.7} aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-neutral-400">
                    {t(preset.descriptionKey)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                data-testid={`agent-skill-preset-toggle-${preset.id}`}
                aria-pressed={active}
                onClick={() => togglePreset(preset)}
                className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                  active
                    ? "bg-[#a7ffd4]/15 text-[#a7ffd4] hover:bg-[#a7ffd4]/25"
                    : "bg-white/[0.08] text-neutral-200 hover:bg-white/[0.14]"
                }`}
              >
                {active ? (
                  <Check size={12} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Plus size={12} strokeWidth={2} aria-hidden="true" />
                )}
                <span>
                  {t(active ? "agent.skills.enabled" : "agent.skills.enable")}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {customSkills.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="agent-skills-list">
          {customSkills.map((skill) => (
            <div
              key={skill.id}
              data-testid={`agent-skill-item-${skill.id}`}
              className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-neutral-200"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <TheSvgIcon
                  brand={skill.name}
                  size={16}
                  fallback={
                    <Sparkles
                      size={14}
                      strokeWidth={1.7}
                      className="shrink-0 text-neutral-400"
                      aria-hidden="true"
                    />
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-neutral-100">{skill.name}</div>
                  {skill.description && (
                    <div className="truncate text-[11px] text-neutral-400">{skill.description}</div>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  checked={skill.enabled}
                  onCheckedChange={(checked) => handleToggle(skill.id, checked)}
                  label={skill.name}
                />
                <button
                  type="button"
                  className={LINK_BUTTON_CLASS}
                  onClick={() => handleRemove(skill.id)}
                >
                  {t("agent.mcp.remove")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="agent-skills-form-toggle"
          aria-expanded={formOpen}
          aria-controls={formId}
          className={SECONDARY_BTN_CLASS}
          onClick={() => setFormOpen((open) => !open)}
        >
          {t(formOpen ? "agent.mcp.hideForm" : "agent.skills.add")}
        </button>
        <button
          type="button"
          data-testid="agent-skills-import-btn"
          className={SECONDARY_BTN_CLASS}
          onClick={() => fileInputRef.current?.click()}
        >
          {t("agent.skills.importMd")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.txt"
          className="hidden"
          onChange={handleImportFile}
        />
      </div>

      {error && (
        <p role="alert" className="text-xs text-rose-400">
          {t("agent.skills.invalid")}
        </p>
      )}

      {formOpen && (
        <form id={formId} onSubmit={handleAdd} className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3.5">
          <SettingsField label={t("agent.skills.name")}>
            <input
              className={SETTINGS_INPUT_CLASS}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </SettingsField>
          <SettingsField label={t("agent.skills.description")}>
            <input
              className={SETTINGS_INPUT_CLASS}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </SettingsField>
          <SettingsField label={t("agent.skills.content")}>
            <textarea
              rows={5}
              className={`${SETTINGS_INPUT_CLASS} resize-y font-mono`}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
            />
          </SettingsField>
          <button
            type="submit"
            className="min-h-9 rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-neutral-200 outline-none hover:bg-white/10 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("agent.skills.save")}
          </button>
        </form>
      )}
    </SettingsSection>
  );
}
