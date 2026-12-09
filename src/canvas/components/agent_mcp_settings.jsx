import { useEffect, useId, useState } from "react";
import { Box, Boxes, Check, Frame, Globe, Layers, Plus, Terminal } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { getSetting, setSetting } from "../../shared/settings.js";
import {
  MCP_SERVERS_KEY,
  MCP_SERVER_PRESETS,
  validateMcpServers,
} from "../../shared/agent_mcp_servers.js";
import SettingsSection, {
  SETTINGS_INPUT_CLASS,
  SettingsField,
} from "./settings_section.jsx";
import CustomSelect from "./custom_select.jsx";
import { ProviderLogo } from "./provider_icons.jsx";
import { TheSvgIcon } from "./thesvg_icon.jsx";

const ICON_TILE_CLASS = "bg-black text-neutral-200";

const PRESET_ICONS = {
  // lucide-react ships no Figma glyph; a Frame reads as "design file" here.
  figma: Frame,
  tripo: Boxes,
  blender: Box,
  forma: Layers,
  playwright: Globe,
  "claude-code": Terminal,
};

function presetToServer(preset) {
  return preset.type === "stdio"
    ? {
        id: preset.id,
        type: "stdio",
        command: preset.command,
        args: [...(preset.args ?? [])],
        env: { ...(preset.env ?? {}) },
      }
    : {
        id: preset.id,
        type: "http",
        url: preset.url,
        headers: { ...(preset.headers ?? {}) },
      };
}

export default function AgentMcpSettings() {
  const { t } = useI18n();
  const formId = useId();
  // Keep servers (#1) and formOpen (#2) first for test harness stability.
  const [servers, setServers] = useState(
    () => getSetting(MCP_SERVERS_KEY) ?? [],
  );
  const [formOpen, setFormOpen] = useState(false);
  const [type, setType] = useState("stdio");
  const [id, setId] = useState("");
  const [target, setTarget] = useState("");
  const [args, setArgs] = useState("[]");
  const [values, setValues] = useState("{}");
  const [error, setError] = useState(false);

  const save = (next) => {
    setSetting(MCP_SERVERS_KEY, next);
    setServers(next);
  };

  const installedIds = new Set(servers.map((server) => server.id));
  const presetIds = new Set(MCP_SERVER_PRESETS.map((preset) => preset.id));
  const customServers = servers.filter((server) => !presetIds.has(server.id));

  const togglePreset = (preset) => {
    if (installedIds.has(preset.id)) {
      save(servers.filter((item) => item.id !== preset.id));
      return;
    }
    try {
      save(validateMcpServers([...servers, presetToServer(preset)]));
    } catch {
      // ignore invalid preset
    }
  };

  const add = (event) => {
    event.preventDefault();
    try {
      const server =
        type === "stdio"
          ? {
              id: id.trim(),
              type,
              command: target.trim(),
              args: JSON.parse(args),
              env: JSON.parse(values),
            }
          : {
              id: id.trim(),
              type,
              url: target.trim(),
              headers: JSON.parse(values),
            };
      save(validateMcpServers([...servers, server]));
      setId("");
      setTarget("");
      setArgs("[]");
      setValues("{}");
      setError(false);
      setFormOpen(false);
    } catch {
      setError(true);
    }
  };

  const gatewayBridge = typeof window !== "undefined" ? window.vooDesktop?.mcpGateway : null;
  const [gateway, setGateway] = useState(null);
  const [gatewayPort, setGatewayPort] = useState("");
  const [gatewayBusy, setGatewayBusy] = useState(false);
  const [revealToken, setRevealToken] = useState(false);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    if (!gatewayBridge) return undefined;
    let cancelled = false;
    gatewayBridge.status().then((next) => {
      if (cancelled || !next) return;
      setGateway(next);
      setGatewayPort(String(next.port ?? ""));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [gatewayBridge]);

  const updateGateway = async (operation) => {
    if (!gatewayBridge || gatewayBusy) return;
    setGatewayBusy(true);
    try {
      const next = await operation();
      if (next) {
        setGateway(next);
        setGatewayPort(String(next.port ?? ""));
      }
    } finally {
      setGatewayBusy(false);
    }
  };

  const exportAuditFile = async () => {
    const payload = await gatewayBridge?.exportAudit?.();
    if (!payload) return;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `voo-mcp-audit-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const copyText = async (kind, value) => {
    if (!value) return;
    try {
      await navigator.clipboard?.writeText?.(value);
      setCopied(kind);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  };

  const gatewayButtonClass = "min-h-8 rounded-lg bg-white/[0.08] px-2.5 py-1 text-xs text-neutral-200 outline-none transition-colors hover:bg-white/[0.14] disabled:opacity-50";

  return (
    <>
    <SettingsSection title={t("mcpGateway.title")} hint={t("mcpGateway.hint")}>
      {!gatewayBridge ? (
        <p className="text-xs text-neutral-400">{t("mcpGateway.unavailable")}</p>
      ) : (
        <div className="flex flex-col gap-3" data-testid="mcp-gateway-settings">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={gatewayButtonClass} disabled={gatewayBusy} onClick={() => updateGateway(() => gatewayBridge.setEnabled(!gateway?.enabled))}>
              {gateway?.enabled ? t("mcpGateway.disable") : t("mcpGateway.enable")}
            </button>
            <span className="text-xs text-neutral-300">
              {gateway?.running ? t("mcpGateway.running") : t("mcpGateway.stopped")}
            </span>
            <span className="text-xs text-neutral-500">
              {gateway?.canvasConnected === true ? t("mcpGateway.canvasConnected") : gateway?.canvasConnected === false ? t("mcpGateway.canvasDisconnected") : t("mcpGateway.canvasUnknown")}
            </span>
            <button type="button" className={gatewayButtonClass} disabled={gatewayBusy} onClick={() => updateGateway(() => gatewayBridge.checkCanvas())}>
              {t("mcpGateway.checkCanvas")}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-300">
              {t("mcpGateway.scope")}: {gateway?.scope === "write" ? t("mcpGateway.scopeWrite") : t("mcpGateway.scopeRead")}
            </span>
            <button type="button" className={gatewayButtonClass} disabled={gatewayBusy} onClick={() => updateGateway(() => gatewayBridge.setScope(gateway?.scope === "write" ? "read" : "write"))}>
              {gateway?.scope === "write" ? t("mcpGateway.disableWrite") : t("mcpGateway.enableWrite")}
            </button>
          </div>
          {gateway?.scope === "write" && (
            <p className="text-xs text-amber-300">{t("mcpGateway.writeWarning")}</p>
          )}
          <SettingsField label={t("mcpGateway.address")}>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate text-xs text-neutral-300">{gateway?.url ?? ""}</code>
              <button type="button" className={gatewayButtonClass} onClick={() => copyText("url", gateway?.url)}>
                {copied === "url" ? t("mcpGateway.copied") : t("mcpGateway.copy")}
              </button>
            </div>
          </SettingsField>
          <SettingsField label={t("mcpGateway.port")}>
            <div className="flex items-center gap-2">
              <input className={SETTINGS_INPUT_CLASS} inputMode="numeric" value={gatewayPort} onChange={(event) => setGatewayPort(event.target.value.replace(/[^0-9]/g, ""))} />
              <button type="button" className={gatewayButtonClass} disabled={gatewayBusy || !gatewayPort} onClick={() => updateGateway(() => gatewayBridge.setPort(Number(gatewayPort)))}>
                {t("mcpGateway.apply")}
              </button>
            </div>
          </SettingsField>
          <SettingsField label={t("mcpGateway.token")}>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate text-xs text-neutral-300">{revealToken ? gateway?.token : gateway?.tokenMasked}</code>
              <button type="button" className={gatewayButtonClass} onClick={() => setRevealToken((value) => !value)}>
                {revealToken ? t("mcpGateway.hide") : t("mcpGateway.show")}
              </button>
              <button type="button" className={gatewayButtonClass} onClick={() => copyText("token", gateway?.token)}>
                {copied === "token" ? t("mcpGateway.copied") : t("mcpGateway.copy")}
              </button>
              <button type="button" className={gatewayButtonClass} disabled={gatewayBusy} onClick={() => updateGateway(() => gatewayBridge.rotateToken())}>
                {t("mcpGateway.rotate")}
              </button>
            </div>
          </SettingsField>
          <p className="text-xs text-neutral-500">{t("mcpGateway.tokenRotateHint")}</p>
          <div className="flex flex-col gap-1 text-xs text-neutral-400">
            <p className="font-medium text-neutral-300">{t("mcpGateway.guide")}</p>
            <p>{t("mcpGateway.guideChatgpt")}</p>
            <p>{t("mcpGateway.guideGemini")}</p>
            <p>{t("mcpGateway.guideGeneric")}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-neutral-300">{t("mcpGateway.recentErrors")}</p>
            {gateway?.recentErrors?.length ? (
              <ul className="mt-1 flex flex-col gap-1 text-xs text-rose-300">
                {gateway.recentErrors.map((entry, index) => (
                  <li key={`${entry.at}-${index}`}>{entry.at} · {entry.code}: {entry.message}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-neutral-500">{t("mcpGateway.noErrors")}</p>
            )}
          </div>
          <div data-testid="mcp-gateway-audit">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-neutral-300">{t("mcpGateway.audit")}</p>
              <div className="flex items-center gap-2">
                <button type="button" className={gatewayButtonClass} onClick={() => exportAuditFile()}>
                  {t("mcpGateway.exportAudit")}
                </button>
                <button type="button" className={gatewayButtonClass} disabled={gatewayBusy || !gateway?.audit?.length} onClick={() => updateGateway(() => gatewayBridge.clearAudit())}>
                  {t("mcpGateway.clearAudit")}
                </button>
              </div>
            </div>
            <p className="mt-1 text-xs text-neutral-500">{t("mcpGateway.exportAuditHint")}</p>
            {gateway?.audit?.length ? (
              <ul className="mt-1 flex flex-col gap-1 text-xs text-neutral-400">
                {gateway.audit.map((entry, index) => (
                  <li key={`${entry.at}-${index}`} className="flex flex-wrap gap-x-2">
                    <span className="text-neutral-300">{entry.tool}</span>
                    <span>{entry.scope === "write" ? t("mcpGateway.scopeWrite") : t("mcpGateway.scopeRead")}</span>
                    <span className={entry.ok ? "text-emerald-400" : "text-rose-400"}>
                      {entry.ok ? t("mcpGateway.auditOk") : (entry.errorCode || t("mcpGateway.auditError"))}
                    </span>
                    <span>{entry.durationMs} ms</span>
                    <span className="text-neutral-500">{entry.at}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-neutral-500">{t("mcpGateway.auditEmpty")}</p>
            )}
          </div>
        </div>
      )}
    </SettingsSection>
    <SettingsSection title={t("agent.mcp.title")} hint={t("agent.mcp.hint")} flush>
      {/* App-store style 1-click installable MCP connectors */}
      <div
        data-testid="agent-mcp-store-grid"
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
      >
        {MCP_SERVER_PRESETS.map((preset) => {
          const Icon = PRESET_ICONS[preset.id] ?? Box;
          const installed = installedIds.has(preset.id);
          return (
            <div
              key={preset.id}
              data-testid={`agent-mcp-card-${preset.id}`}
              className={`flex items-start gap-3 rounded-2xl p-3.5 transition-colors ${
                installed ? "bg-white/[0.08]" : "bg-white/[0.04]"
              }`}
            >
              <div
                className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${ICON_TILE_CLASS}`}
              >
                <TheSvgIcon
                  brand={preset.id}
                  size={18}
                  fallback={
                    preset.id === "tripo" ? (
                      <ProviderLogo providerId="tripo" size={18} />
                    ) : (
                      <Icon size={17} strokeWidth={1.5} aria-hidden="true" />
                    )
                  }
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-neutral-100">
                      {t(preset.labelKey)}
                    </div>
                    {preset.descKey ? (
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-neutral-400">
                        {t(preset.descKey)}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] uppercase tracking-wider text-neutral-400">
                    {preset.type}
                  </span>
                  <button
                    type="button"
                    data-testid={`agent-mcp-install-${preset.id}`}
                    aria-pressed={installed}
                    onClick={() => togglePreset(preset)}
                    className={`flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/30 ${
                      installed
                        ? "bg-neutral-800 text-white hover:bg-rose-500/15 hover:text-rose-300"
                        : "bg-white text-black hover:bg-neutral-200"
                    }`}
                  >
                    {installed ? (
                      <>
                        <Check size={12} strokeWidth={2} aria-hidden="true" />
                        <span>{t("agent.mcp.installed")}</span>
                      </>
                    ) : (
                      <>
                        <Plus size={12} strokeWidth={2} aria-hidden="true" />
                        <span>{t("agent.mcp.install")}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Manually added custom MCP servers */}
      {customServers.length > 0 && (
        <div className="flex flex-col gap-2 pt-1">
          <span className="text-[11px] font-medium text-neutral-400">
            {t("agent.mcp.customServers")}
          </span>
          {customServers.map((server) => (
            <div
              key={server.id}
              className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-neutral-200"
            >
              <span className="flex min-w-0 items-center gap-2">
                <TheSvgIcon
                  brand={`${server.id} ${server.command ?? ""} ${server.url ?? ""}`}
                  size={16}
                  fallback={
                    <Box
                      size={15}
                      strokeWidth={1.6}
                      className="shrink-0 text-neutral-400"
                      aria-hidden="true"
                    />
                  }
                />
                <span className="min-w-0 truncate">
                  {server.id} ·{" "}
                  <span className="text-neutral-400">{server.type}</span>
                </span>
              </span>
              <button
                type="button"
                className="rounded-md px-2 py-1 text-[11px] text-neutral-400 outline-none transition-colors hover:bg-rose-500/15 hover:text-rose-300 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                onClick={() =>
                  save(servers.filter((item) => item.id !== server.id))
                }
              >
                {t("agent.mcp.remove")}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Secondary entry: add custom MCP server */}
      <button
        type="button"
        data-testid="agent-mcp-form-toggle"
        aria-expanded={formOpen}
        aria-controls={formId}
        className="min-h-8 self-start rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
        onClick={() => setFormOpen((open) => !open)}
      >
        {t(formOpen ? "agent.mcp.hideForm" : "agent.mcp.showForm")}
      </button>

      {formOpen && (
        <form
          id={formId}
          onSubmit={add}
          className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3.5"
        >
          <SettingsField label={t("agent.mcp.type")}>
            <CustomSelect
              className={SETTINGS_INPUT_CLASS}
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setTarget("");
                setValues("{}");
              }}
            >
              <option value="stdio">{t("agent.mcp.stdio")}</option>
              <option value="http">{t("agent.mcp.http")}</option>
            </CustomSelect>
          </SettingsField>
          <SettingsField label={t("agent.mcp.id")}>
            <input
              className={SETTINGS_INPUT_CLASS}
              value={id}
              onChange={(e) => setId(e.target.value)}
              required
            />
          </SettingsField>
          <SettingsField
            label={t(type === "stdio" ? "agent.mcp.command" : "agent.mcp.url")}
          >
            <input
              className={SETTINGS_INPUT_CLASS}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              required
            />
          </SettingsField>
          {type === "stdio" && (
            <SettingsField label={t("agent.mcp.args")}>
              <input
                className={SETTINGS_INPUT_CLASS}
                value={args}
                onChange={(e) => setArgs(e.target.value)}
              />
            </SettingsField>
          )}
          <SettingsField
            label={t(type === "stdio" ? "agent.mcp.env" : "agent.mcp.headers")}
          >
            <textarea
              className={SETTINGS_INPUT_CLASS}
              value={values}
              onChange={(e) => setValues(e.target.value)}
            />
          </SettingsField>
          {error && (
            <p role="alert" className="text-xs text-rose-400">
              {t("agent.mcp.invalid")}
            </p>
          )}
          <button
            type="submit"
            className="min-h-9 rounded-xl bg-white px-3 py-2 text-xs font-medium text-black outline-none transition-colors hover:bg-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("agent.mcp.add")}
          </button>
        </form>
      )}
    </SettingsSection>
    </>
  );
}
