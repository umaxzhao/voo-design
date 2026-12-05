import { useId, useRef, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { getSetting, setSetting } from "../../shared/settings.js";
import {
  AGENT_SKILLS_KEY,
  parseSkillMarkdown,
  validateAgentSkills,
} from "../../shared/agent_skills.js";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import { Switch } from "./ui/switch.jsx";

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
  const [skills, setSkills] = useState(() => {
    const raw = getSetting(AGENT_SKILLS_KEY);
    try {
      return Array.isArray(raw) ? validateAgentSkills(raw) : [];
    } catch {
      return [];
    }
  });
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

  return (
    <SettingsSection title={t("agent.skills.title")} hint={t("agent.skills.hint")}>
      {skills.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="agent-skills-list">
          {skills.map((skill) => (
            <div
              key={skill.id}
              data-testid={`agent-skill-item-${skill.id}`}
              className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-neutral-200"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-neutral-100">{skill.name}</div>
                {skill.description && (
                  <div className="truncate text-[11px] text-neutral-400">{skill.description}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  checked={skill.enabled}
                  onCheckedChange={(checked) => handleToggle(skill.id, checked)}
                  aria-label={skill.name}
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
