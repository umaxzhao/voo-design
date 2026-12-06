import { useState } from "react";
import PropTypes from "prop-types";
import { ChevronDown } from "lucide-react";
import { ProviderLogo } from "../provider_icons.jsx";
import { IconApi, IconCheck, ICON_STROKE_WIDTH } from "../../icons.jsx";
import { getVisibleCliAgents } from "../../../shared/cli-agents.js";
import { AGENT_DEFAULT_MODELS } from "./onboarding_agent_model.js";
import {
  AGENT_STATUS,
  AGENT_STATUS_KEY,
  DETECTION_PHASE,
  cliAgentStatus,
  customAgentStatus,
} from "./agent_status_model.js";

const FOCUS_CLASS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40";
// Both provider groups share four desktop columns; overflow wraps naturally.
const CARD_GRID_CLASS = "grid grid-cols-2 gap-2 sm:grid-cols-4";
/** Cards keep the dialog's established order; platforms not listed follow the catalog. */
const CARD_ORDER = ["codex", "claude", "antigravity", "deepseek-harness"];

/**
 * The CLI platforms a first-run card can pick: visible in the catalog and
 * runnable as a native agent (they have a default model to apply on selection).
 */
export function selectableCliAgents(agents = getVisibleCliAgents(), order = CARD_ORDER) {
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
  return agents
    .filter((agent) => Object.hasOwn(AGENT_DEFAULT_MODELS, agent.id))
    .sort((a, b) => rank(a.id) - rank(b.id));
}

/** Test ids of the first-run dialog; other hosts pass their own via `testIds`. */
const DEFAULT_TEST_IDS = Object.freeze({
  grid: "first-run-agent-grid",
  card: "first-run-agent-card",
  status: "first-run-agent-status",
});

/** Additional discoverable CLI & local agents shown inside the expandable drawer. */
const EXTRA_LOCAL_CLI_AGENTS = [
  {
    id: "gemini-cli",
    providerId: "gemini",
    displayName: "Gemini CLI",
    installCmd: "npm install -g @google/gemini-cli",
  },
  {
    id: "ollama",
    providerId: "ollama",
    displayName: "Ollama",
    installCmd: "brew install ollama",
  },
];

function AgentCard({
  id,
  icon,
  name,
  subtitle,
  status,
  statusText,
  selected,
  onSelect,
  testIds,
  compact = false,
  layout = "grid",
}) {
  const settled = status !== AGENT_STATUS.CHECKING;
  if (layout === "list") {
    return (
      <button
        type="button"
        aria-pressed={selected}
        data-testid={`${testIds.card}-${id}`}
        onClick={onSelect}
        className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${FOCUS_CLASS} ${
          selected ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-black text-neutral-100"
          >
            {icon}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-medium text-neutral-100">
              {name}
            </span>
            {subtitle ? (
              <span className="truncate font-mono text-[10px] text-neutral-400">
                {subtitle}
              </span>
            ) : null}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2.5">
          <span
            data-testid={`${testIds.status}-${id}`}
            data-status={status}
            className={`text-[11px] ${
              status === AGENT_STATUS.CONNECTED ? "text-[#a7ffd4]" : "text-neutral-400"
            } ${settled ? "" : "animate-pulse"}`}
          >
            {status === AGENT_STATUS.CONNECTED ? (
              <span className="mr-1 inline-block size-1.5 rounded-full bg-[#a7ffd4]" aria-hidden="true" />
            ) : null}
            {statusText}
          </span>
          <span
            aria-hidden="true"
            className={`flex size-4 shrink-0 items-center justify-center rounded-full ${
              selected ? "bg-white text-black" : "bg-white/[0.08]"
            }`}
          >
            {selected ? <IconCheck size={10} strokeWidth={3} /> : null}
          </span>
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid={`${testIds.card}-${id}`}
      onClick={onSelect}
      className={`relative flex min-w-0 flex-col items-center justify-center text-center transition-colors ${FOCUS_CLASS} ${
        compact ? "min-h-[76px] gap-1 rounded-xl p-2.5" : "min-h-[116px] gap-2 rounded-2xl p-3"
      } ${
        selected ? "bg-white/[0.1]" : "bg-white/[0.04] hover:bg-white/[0.07]"
      }`}
    >
      {selected && (
        <span aria-hidden="true" className={`absolute flex size-4 items-center justify-center rounded-full bg-white text-black ${compact ? "right-1.5 top-1.5" : "right-2 top-2"}`}>
          <IconCheck size={10} strokeWidth={3} />
        </span>
      )}
      <span aria-hidden="true" className={`flex items-center justify-center text-neutral-100 ${compact ? "size-5" : "size-7"}`}>{icon}</span>
      <span className={`max-w-full break-normal font-medium text-neutral-100 ${compact ? "text-[11px]" : "text-xs font-semibold"}`}>{name}</span>
      <span
        data-testid={`${testIds.status}-${id}`}
        data-status={status}
        className={`max-w-full break-words ${compact ? "text-[10px]" : "text-[11px]"} ${status === AGENT_STATUS.CONNECTED ? "text-[#a7ffd4]" : "text-neutral-400"} ${settled ? "" : "animate-pulse"}`}
      >
        {status === AGENT_STATUS.CONNECTED ? (
          <span className="mr-1 inline-block size-1.5 rounded-full bg-[#a7ffd4]" aria-hidden="true" />
        ) : null}
        {statusText}
      </span>
    </button>
  );
}

AgentCard.propTypes = {
  id: PropTypes.string.isRequired,
  icon: PropTypes.node.isRequired,
  name: PropTypes.string.isRequired,
  subtitle: PropTypes.string,
  status: PropTypes.string.isRequired,
  statusText: PropTypes.string.isRequired,
  selected: PropTypes.bool.isRequired,
  onSelect: PropTypes.func.isRequired,
  testIds: PropTypes.shape({ card: PropTypes.string.isRequired, status: PropTypes.string.isRequired }).isRequired,
  compact: PropTypes.bool,
  layout: PropTypes.oneOf(["grid", "list"]),
};

/**
 * Two groups of cards: agents first (row 1), API providers second (row 2).
 *
 * Hosts adapt it through props, not forks: `agentIds` picks and orders the CLI
 * platforms, `showCustom` toggles the custom-model card, `testIds` renames hooks.
 */
export default function AgentCardGrid({
  t, label, selected, detection, customConfigured = false, onSelect,
  agentIds, showCustom = true, showCliAgents = true, testIds = DEFAULT_TEST_IDS,
  cloudProviders = [], compact = false, layout = "grid",
}) {
  const [showMoreCli, setShowMoreCli] = useState(false);
  const [showMoreProviders, setShowMoreProviders] = useState(false);
  const customStatus = customAgentStatus(customConfigured);
  const allVisibleCli = showCliAgents ? getVisibleCliAgents() : [];
  const agents = showCliAgents
    ? selectableCliAgents(allVisibleCli, agentIds).filter((agent) => !agentIds || agentIds.includes(agent.id))
    : [];
  const isList = layout === "list";

  // In list mode, split installed/connected agents from uninstalled ones so
  // uninstalled CLIs + extra local agents stay neatly tucked behind a toggle.
  const installedAgents = [];
  const uninstalledAgents = [];
  if (isList && showCliAgents && !agentIds) {
    const seenIds = new Set();
    for (const agent of agents) {
      seenIds.add(agent.id);
      const st = cliAgentStatus(agent, detection);
      const isNotInstalled =
        detection?.phase === DETECTION_PHASE.DONE && st === AGENT_STATUS.NOT_INSTALLED;
      if (isNotInstalled) {
        uninstalledAgents.push(agent);
      } else {
        installedAgents.push(agent);
      }
    }
    for (const agent of allVisibleCli) {
      if (seenIds.has(agent.id)) continue;
      seenIds.add(agent.id);
      const st = cliAgentStatus(agent, detection);
      if (detection?.phase === DETECTION_PHASE.DONE && st === AGENT_STATUS.CONNECTED) {
        installedAgents.push(agent);
      } else {
        uninstalledAgents.push(agent);
      }
    }
    for (const extra of EXTRA_LOCAL_CLI_AGENTS) {
      if (seenIds.has(extra.id)) continue;
      seenIds.add(extra.id);
      uninstalledAgents.push({ ...extra, discoverOnly: true });
    }
  } else {
    installedAgents.push(...agents);
  }

  const primaryAgents = installedAgents.length > 0 ? installedAgents : agents;
  const moreUninstalledAgents = installedAgents.length > 0 ? uninstalledAgents : [];

  const hasApiProviders = cloudProviders.length > 0 || showCustom;
  const installedAgentsLabel = t("firstRun.provider.installedAgentsLabel");
  const apiLabel = t("firstRun.provider.apiLabel");
  const iconSize = isList ? 18 : compact ? 18 : 28;
  const groupContainerClass = isList
    ? "divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-white/[0.04]"
    : CARD_GRID_CLASS;

  const agentLabel = (agent) => {
    const key = `firstRun.provider.${agent.id}`;
    const translated = t(key);
    return translated === key ? agent.displayName || agent.id : translated;
  };

  return (
    <div data-testid={testIds.grid ?? DEFAULT_TEST_IDS.grid} className="flex flex-col gap-2.5">
      {primaryAgents.length > 0 ? (
        <div role="group" aria-label={label} className="flex flex-col gap-1.5">
          {hasApiProviders ? (
            <span className="text-[11px] font-medium text-neutral-400">
              {installedAgentsLabel}
            </span>
          ) : null}
          <div className={groupContainerClass}>
            {primaryAgents.map((agent) => {
              const status = cliAgentStatus(agent, detection);
              return (
                <AgentCard
                  key={agent.id}
                  id={agent.id}
                  icon={<ProviderLogo providerId={agent.providerId} size={iconSize} />}
                  name={agentLabel(agent)}
                  status={status}
                  statusText={t(AGENT_STATUS_KEY[status])}
                  selected={selected === agent.id}
                  onSelect={() => onSelect(agent.id)}
                  testIds={testIds}
                  compact={compact}
                  layout={layout}
                />
              );
            })}
            {isList && moreUninstalledAgents.length > 0 ? (
              <div>
                <button
                  type="button"
                  data-testid="onboarding-toggle-more-cli"
                  aria-expanded={showMoreCli}
                  onClick={() => setShowMoreCli((open) => !open)}
                  className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-[11px] text-neutral-400 transition-colors hover:bg-white/[0.04] hover:text-neutral-200 ${FOCUS_CLASS}`}
                >
                  <span>
                    {t("firstRun.provider.moreUninstalledCli")} ({moreUninstalledAgents.length})
                  </span>
                  <ChevronDown
                    size={13}
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className={`shrink-0 transition-transform ${showMoreCli ? "rotate-180" : ""}`}
                  />
                </button>
                {showMoreCli ? (
                  <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                    {moreUninstalledAgents.map((agent) => {
                      const status = agent.discoverOnly
                        ? AGENT_STATUS.NOT_INSTALLED
                        : cliAgentStatus(agent, detection);
                      return (
                        <AgentCard
                          key={agent.id}
                          id={agent.id}
                          icon={<ProviderLogo providerId={agent.providerId || agent.id} size={iconSize} />}
                          name={agentLabel(agent)}
                          subtitle={agent.installCmd || undefined}
                          status={status}
                          statusText={t(AGENT_STATUS_KEY[status])}
                          selected={selected === agent.id}
                          onSelect={() => {
                            if (!agent.discoverOnly) onSelect(agent.id);
                          }}
                          testIds={testIds}
                          compact={compact}
                          layout="list"
                        />
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {hasApiProviders && (() => {
        const primaryCloud = isList
          ? cloudProviders.filter((p) => !p.secondary || p.configured || selected === p.id)
          : cloudProviders;
        const secondaryCloud = isList
          ? cloudProviders.filter((p) => p.secondary && !p.configured && selected !== p.id)
          : [];
        return (
        <div role="group" aria-label={apiLabel} className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-neutral-400">{apiLabel}</span>
          <div className={groupContainerClass}>
            {primaryCloud.map((provider) => {
              const status = customAgentStatus(provider.configured);
              return (
                <AgentCard
                  key={provider.id}
                  id={provider.id}
                  icon={<ProviderLogo providerId={provider.logoId ?? provider.id} size={iconSize} />}
                  name={t(provider.labelKey)}
                  status={status}
                  statusText={t(AGENT_STATUS_KEY[status])}
                  selected={selected === provider.id}
                  onSelect={() => onSelect(provider.id)}
                  testIds={testIds}
                  compact={compact}
                  layout={layout}
                />
              );
            })}
            {showCustom && (
              <AgentCard
                id="custom"
                icon={<IconApi size={isList || compact ? 16 : 26} strokeWidth={ICON_STROKE_WIDTH} />}
                name={t("firstRun.provider.custom")}
                status={customStatus}
                statusText={t(AGENT_STATUS_KEY[customStatus])}
                selected={selected === "custom"}
                onSelect={() => onSelect("custom")}
                testIds={testIds}
                compact={compact}
                layout={layout}
              />
            )}
            {isList && secondaryCloud.length > 0 ? (
              <div>
                <button
                  type="button"
                  data-testid="onboarding-toggle-more-providers"
                  aria-expanded={showMoreProviders}
                  onClick={() => setShowMoreProviders((open) => !open)}
                  className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-[11px] text-neutral-400 transition-colors hover:bg-white/[0.04] hover:text-neutral-200 ${FOCUS_CLASS}`}
                >
                  <span>
                    {t("firstRun.provider.moreApiProviders")} ({secondaryCloud.length})
                  </span>
                  <ChevronDown
                    size={13}
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className={`shrink-0 transition-transform ${showMoreProviders ? "rotate-180" : ""}`}
                  />
                </button>
                {showMoreProviders ? (
                  <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                    {secondaryCloud.map((provider) => {
                      const status = customAgentStatus(provider.configured);
                      return (
                        <AgentCard
                          key={provider.id}
                          id={provider.id}
                          icon={<ProviderLogo providerId={provider.logoId ?? provider.id} size={iconSize} />}
                          name={t(provider.labelKey)}
                          status={status}
                          statusText={t(AGENT_STATUS_KEY[status])}
                          selected={selected === provider.id}
                          onSelect={() => onSelect(provider.id)}
                          testIds={testIds}
                          compact={compact}
                          layout="list"
                        />
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        );
      })()}
    </div>
  );
}

AgentCardGrid.propTypes = {
  t: PropTypes.func.isRequired,
  label: PropTypes.string.isRequired,
  selected: PropTypes.string.isRequired,
  detection: PropTypes.shape({ phase: PropTypes.string.isRequired }).isRequired,
  customConfigured: PropTypes.bool,
  onSelect: PropTypes.func.isRequired,
  agentIds: PropTypes.arrayOf(PropTypes.string),
  showCustom: PropTypes.bool,
  showCliAgents: PropTypes.bool,
  cloudProviders: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    labelKey: PropTypes.string.isRequired,
    configured: PropTypes.bool,
  })),
  testIds: PropTypes.shape({ grid: PropTypes.string, card: PropTypes.string.isRequired, status: PropTypes.string.isRequired }),
  compact: PropTypes.bool,
  layout: PropTypes.oneOf(["grid", "list"]),
};
