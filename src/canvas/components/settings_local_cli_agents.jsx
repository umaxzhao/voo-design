import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { getSetting, setSetting } from "../../shared/settings.js";
import { AGENT_SETTING } from "../agent/agent-settings.js";
import { getActiveBotModel, setActiveBotModel } from "../agent/agent-model-selection.js";
import { DEFAULT_AGENT_MODEL } from "../../shared/agent-defaults.js";
import { useI18n } from "../use_i18n.js";
import { useLocalService } from "./agent-panel/use_local_service.js";
import { localServiceDiscovery } from "./agent-panel/local-service-discovery.js";
import { TheSvgIcon } from "./thesvg_icon.jsx";
import { Switch } from "./ui/switch.jsx";

export const DISABLED_CLI_AGENTS_KEY = "voo.disabledCliAgents";

const CLI_AGENT_BADGE_CLASSES = {
  antigravity: "bg-black",
  claude: "bg-[#D97757]/15",
  codex: "bg-black",
};

const CLI_AGENT_ITEMS = [
  {
    id: "antigravity",
    name: "Antigravity",
    command: "agy --sandbox --input-format stream-json",
    bin: "agy",
    defaultModel: "antigravity:gemini-4-neon-medium",
    badge: "AG",
  },
  {
    id: "claude",
    name: "Claude Code",
    command: "claude --output-format stream-json",
    bin: "claude",
    defaultModel: "claude:claude-opus-5-5",
    badge: "CC",
  },
  {
    id: "codex",
    name: "Codex",
    command: "codex exec",
    bin: "codex",
    defaultModel: "codex:gpt-6-astra",
    badge: "CX",
  },
];

function readDisabledIds() {
  const stored = getSetting(DISABLED_CLI_AGENTS_KEY, []);
  return Array.isArray(stored) ? stored : [];
}

/**
 * Orca-style Local CLI Agents list inside Models settings:
 * - Header with detected count pill + Refresh button
 * - Unified dark card with brand badge, command line, status pill, enable switch,
 *   and expandable inline details (permissions, executable path, set-as-default).
 */
export default function SettingsLocalCliAgents() {
  const { t } = useI18n();
  const service = useLocalService();
  const [disabledIds, setDisabledIds] = useState(readDisabledIds);
  const [expandedId, setExpandedId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeModel, setActiveModel] = useState(
    () => getActiveBotModel() || DEFAULT_AGENT_MODEL,
  );
  const [customPaths, setCustomPaths] = useState(() => {
    const map = {};
    for (const item of CLI_AGENT_ITEMS) {
      map[item.id] = getSetting(`voo.cliPath.${item.id}`, "") || "";
    }
    return map;
  });

  const statuses = service.statuses ?? {};
  const detectedCount = CLI_AGENT_ITEMS.filter(
    (item) => statuses[item.id]?.installed === true,
  ).length;

  const toggleEnabled = (id, enabled) => {
    const next = enabled
      ? disabledIds.filter((entry) => entry !== id)
      : [...new Set([...disabledIds, id])];
    setDisabledIds(next);
    setSetting(DISABLED_CLI_AGENTS_KEY, next);
    window.dispatchEvent(new Event("ciw-provider-config-changed"));
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await localServiceDiscovery.refresh?.();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSetDefault = (item) => {
    setActiveModel(item.defaultModel);
    void setActiveBotModel(item.defaultModel);
    if (disabledIds.includes(item.id)) {
      toggleEnabled(item.id, true);
    }
  };

  const handlePathChange = (id, value) => {
    setCustomPaths((prev) => ({ ...prev, [id]: value }));
    setSetting(`voo.cliPath.${id}`, value.trim());
  };

  return (
    <section
      data-testid="settings-local-cli-agents"
      className="flex flex-col gap-2.5"
    >
      {/* Orca-style section header: title + detected badge + refresh */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-medium text-neutral-100">
            {t("settings.cliAgents.title")}
          </h3>
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-neutral-300">
            {t("settings.cliAgents.detected", { count: detectedCount })}
          </span>
        </div>

        <button
          type="button"
          data-testid="cli-agents-refresh"
          disabled={refreshing}
          onClick={() => void handleRefresh()}
          className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-neutral-400 outline-none transition-colors hover:bg-white/[0.06] hover:text-neutral-100 disabled:opacity-40 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
        >
          <RefreshCw
            size={12}
            strokeWidth={1.6}
            aria-hidden="true" className={refreshing ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          <span>{t("settings.cliAgents.refresh")}</span>
        </button>
      </div>

      {/* Unified dark card matching Orca's clean divider rows */}
      <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-white/[0.04]">
        {CLI_AGENT_ITEMS.map((item) => {
          const status = statuses[item.id] ?? null;
          const installed = status?.installed === true;
          const enabled = !disabledIds.includes(item.id);
          const expanded = expandedId === item.id;
          const isDefault = String(activeModel || "").startsWith(`${item.id}:`);
          const displayPath = customPaths[item.id] || status?.path || item.bin;

          return (
            <div
              key={item.id}
              data-testid={`cli-agent-row-${item.id}`}
              className="flex flex-col"
            >
              <div className="flex items-center gap-3 px-4 py-3">
                {/* Left brand icon tile */}
                <div
                  className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${
                    CLI_AGENT_BADGE_CLASSES[item.id] ?? "bg-black"
                  }`}
                >
                  <TheSvgIcon
                    brand={item.id}
                    size={17}
                    fallback={
                      <Terminal
                        size={15}
                        strokeWidth={1.6}
                        className="text-neutral-200"
                        aria-hidden="true"
                      />
                    }
                  />
                </div>

                {/* Name + monospace command */}
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : item.id)}
                  className="flex min-w-0 flex-1 flex-col text-left outline-none"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-neutral-100">
                      {item.name}
                    </span>
                    {isDefault ? (
                      <span className="rounded-md bg-neutral-800 px-1.5 py-0.5 text-[9px] font-medium text-white">
                        {t("settings.cliAgents.isDefault")}
                      </span>
                    ) : null}
                  </div>
                  <span className="mt-0.5 truncate font-mono text-[10px] text-neutral-400">
                    {item.command}
                  </span>
                </button>

                {/* Right controls: status pill + Switch + expand chevron */}
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      installed
                        ? "bg-neutral-800 text-white"
                        : "bg-white/[0.05] text-neutral-400"
                    }`}
                  >
                    {installed
                      ? status?.version
                        ? `${t("settings.cliAgents.ready")} ${status.version.split(" ")[0]}`
                        : t("settings.cliAgents.ready")
                      : t("settings.cliAgents.notFound")}
                  </span>

                  <Switch
                    checked={enabled}
                    onChange={(next) => toggleEnabled(item.id, next)}
                    label={item.name}
                  />

                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={item.name}
                    onClick={() => setExpandedId(expanded ? null : item.id)}
                    className="flex size-6 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
                  >
                    {expanded ? (
                      <ChevronDown size={14} strokeWidth={1.6} />
                    ) : (
                      <ChevronRight size={14} strokeWidth={1.6} />
                    )}
                  </button>
                </div>
              </div>

              {/* Inline expanded detail drawer (Orca style) */}
              {expanded ? (
                <div className="flex flex-col gap-3 bg-white/[0.02] px-4 pb-3.5 pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-neutral-400">
                      {t("settings.cliAgents.permission")}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 py-1 text-[10px] text-amber-300">
                      <ShieldCheck size={12} strokeWidth={1.6} aria-hidden="true" />
                      <span>{t("settings.cliAgents.permissionMcp")}</span>
                    </span>
                  </div>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-neutral-400">
                      {t("settings.cliAgents.command")}
                    </span>
                    <input
                      type="text"
                      value={displayPath}
                      onChange={(event) =>
                        handlePathChange(item.id, event.target.value)
                      }
                      spellCheck={false}
                      className="h-8 w-full rounded-xl bg-neutral-800 px-3 font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                    />
                    <span className="text-[10px] text-neutral-400">
                      {t("settings.cliAgents.commandHint")}
                    </span>
                  </label>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={isDefault}
                      onClick={() => handleSetDefault(item)}
                      className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                        isDefault
                          ? "bg-white/[0.06] text-neutral-400 cursor-default"
                          : "bg-white text-black hover:bg-neutral-200"
                      }`}
                    >
                      {isDefault ? <Check size={12} strokeWidth={2} /> : null}
                      <span>
                        {t(
                          isDefault
                            ? "settings.cliAgents.isDefault"
                            : "settings.cliAgents.setDefault",
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
