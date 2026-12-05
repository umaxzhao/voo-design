import { useState } from "react";
import { useI18n } from "../use_i18n.js";
import AgentAssistantSettings from "./agent_assistant_settings.jsx";
import AgentMcpSettings from "./agent_mcp_settings.jsx";
import SettingsTabStrip, { SettingsTabPanel } from "./settings_tab_strip.jsx";

export const AGENT_TAB = { ASSISTANT: "assistant", MCP: "mcp" };
const AGENT_TAB_PREFIX = "agent-settings";
const DEFAULT_AGENT_TAB = AGENT_TAB.ASSISTANT;

/** Tab order and labels; the Assistant/Bots tab is first and the default. */
const AGENT_TABS = [
  { id: AGENT_TAB.ASSISTANT, labelKey: "settings.assistant.tabAssistant" },
  { id: AGENT_TAB.MCP, labelKey: "settings.assistant.tabMcp" },
];

/** Renders only the selected tab's content. */
function AgentTabContent({ tab }) {
  if (tab === AGENT_TAB.MCP) return <AgentMcpSettings />;
  return <AgentAssistantSettings />;
}

/** AI Bot settings tabs: Assistant/Bots and MCP Servers. Models & Local CLI live in Models. */
export default function AgentSettings() {
  const { t } = useI18n();
  const [tab, setTab] = useState(DEFAULT_AGENT_TAB);
  const selectedTab = AGENT_TABS.some((item) => item.id === tab)
    ? tab
    : DEFAULT_AGENT_TAB;
  const tabs = AGENT_TABS.map(({ id, labelKey }) => ({
    id,
    label: t(labelKey),
    testId: `agent-settings-tab-${id}`,
  }));

  return (
    <div className="flex flex-col gap-3">
      <SettingsTabStrip
        tabs={tabs}
        selectedId={selectedTab}
        onSelect={setTab}
        label={t("settings.tabAssistant")}
        idPrefix={AGENT_TAB_PREFIX}
        columnsClass="grid-cols-2"
      />
      <SettingsTabPanel
        idPrefix={AGENT_TAB_PREFIX}
        selectedId={selectedTab}
        testId="agent-settings-panel"
      >
        <AgentTabContent tab={selectedTab} />
      </SettingsTabPanel>
    </div>
  );
}
