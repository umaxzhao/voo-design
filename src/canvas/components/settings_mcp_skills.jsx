import { useState } from "react";
import { useI18n } from "../use_i18n.js";
import AgentMcpSettings from "./agent_mcp_settings.jsx";
import AgentSkillsSettings from "./agent_skills_settings.jsx";
import SettingsTabStrip, { SettingsTabPanel } from "./settings_tab_strip.jsx";

export const MCP_SKILLS_TAB = { MCP: "mcp", SKILLS: "skills" };
const TAB_PREFIX = "mcp-skills-settings";

const SUB_TABS = [
  { id: MCP_SKILLS_TAB.MCP, labelKey: "settings.assistant.tabMcp" },
  { id: MCP_SKILLS_TAB.SKILLS, labelKey: "settings.mcpSkills.tabSkills" },
];

export default function SettingsMcpSkills({ initialSection = MCP_SKILLS_TAB.MCP }) {
  const { t } = useI18n();
  const [tab, setTab] = useState(
    SUB_TABS.some((item) => item.id === initialSection) ? initialSection : MCP_SKILLS_TAB.MCP,
  );

  const tabs = SUB_TABS.map(({ id, labelKey }) => ({
    id,
    label: t(labelKey),
    testId: `mcp-skills-tab-${id}`,
  }));

  return (
    <div className="flex flex-col gap-3" data-testid="settings-mcp-skills">
      <SettingsTabStrip
        tabs={tabs}
        selectedId={tab}
        onSelect={setTab}
        label={t("settings.tabMcpSkills")}
        idPrefix={TAB_PREFIX}
        columnsClass="grid-cols-2"
        variant="segmented"
      />
      <SettingsTabPanel idPrefix={TAB_PREFIX} selectedId={tab} testId="mcp-skills-panel">
        {tab === MCP_SKILLS_TAB.SKILLS ? <AgentSkillsSettings /> : <AgentMcpSettings />}
      </SettingsTabPanel>
    </div>
  );
}
