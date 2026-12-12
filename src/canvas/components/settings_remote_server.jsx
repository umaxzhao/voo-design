import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Laptop,
  Plus,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react";
import {
  VOO_REMOTE_SERVER_MODE,
  parseRemoteShareInput,
} from "../../shared/remote_server_contract.js";
import {
  REMOTE_SERVER_CHANGED_EVENT,
  activateRemoteServer,
  disconnectRemoteServer,
  getActiveRemoteServerId,
  listRemoteServers,
  pairWithRemoteServer,
  removeRemoteServer,
} from "../../shared/remote_server_client.js";
import {
  joinRemoteServerCollab,
  setRemoteCollabAccess,
  startRemoteServerCollab,
  stopRemoteServerCollab,
  useRemoteCollabState,
} from "../collab/use_remote_collab.js";
import { useI18n } from "../use_i18n.js";
import { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import EditorTooltip from "./editor_tooltip.jsx";
import { nextTabIndex } from "./tab_roving.js";

const MODE_OPTIONS = [
  { id: VOO_REMOTE_SERVER_MODE.LAN, labelKey: "settings.remoteServer.modeLan" },
  { id: VOO_REMOTE_SERVER_MODE.TAILSCALE, labelKey: "settings.remoteServer.modeTailscale" },
  { id: VOO_REMOTE_SERVER_MODE.CLOUDFLARE, labelKey: "settings.remoteServer.modeCloudflare" },
];

/**
 * Roving index for the share-transport tablist. A selected transport that is
 * not in the list starts from the first tab, matching the rendered selection.
 */
export function remoteTransportTabIndex(selectedMode, key) {
  const index = MODE_OPTIONS.findIndex((option) => option.id === selectedMode);
  const target = nextTabIndex(key, Math.max(index, 0), MODE_OPTIONS.length);
  return target === null ? null : MODE_OPTIONS[target].id;
}

/**
 * Props shared by the tablist and its tabs: one tab stop on the selected
 * transport, arrows/Home/End move the selection (wrapping), and focus follows
 * it because the tabs are siblings inside the tablist.
 */
export function remoteTransportTabsProps(selectedMode, mode, { onSelect } = {}) {
  return {
    tabIndex: mode === selectedMode ? 0 : -1,
    onKeyDown: (event) => {
      const targetId = remoteTransportTabIndex(selectedMode, event.key);
      if (targetId === null) return;
      event.preventDefault();
      onSelect?.(targetId);
      const targetIndex = MODE_OPTIONS.findIndex((option) => option.id === targetId);
      event.currentTarget.querySelectorAll('[role="tab"]')[targetIndex]?.focus();
    },
  };
}

function errorKeyForCode(code) {
  switch (code) {
    case "remoteServer.invalidUrl":
      return "settings.remoteServer.errInvalidUrl";
    case "remoteServer.pairCodeRequired":
      return "settings.remoteServer.errPairCodeRequired";
    case "remoteServer.invalidPairCode":
      return "settings.remoteServer.errInvalidPairCode";
    default:
      return "settings.remoteServer.errUnreachable";
  }
}

const LOCAL_ENGINE_LOOPBACK = "http://127.0.0.1:1234";

function createLoopbackRemoteServerBridge(initialToken) {
  let token = initialToken;
  const handshake = async () => {
    const res = await fetch(`${LOCAL_ENGINE_LOOPBACK}/auth/handshake`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Voo-Client": "desktop-web" },
      body: JSON.stringify({ client: "desktop-web" }),
    });
    const data = await res.json().catch(() => ({}));
    if (data?.ok && data?.token) {
      token = data.token;
      return token;
    }
    throw new Error(data?.error || "handshake_failed");
  };
  const call = async (path, method = "GET", body = undefined) => {
    const run = (auth) =>
      fetch(`${LOCAL_ENGINE_LOOPBACK}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${auth}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    let resp = await run(token || (await handshake()));
    if (resp.status === 401) {
      resp = await run(await handshake());
    }
    return resp.json();
  };
  return {
    status: () => call("/remote-server/status", "GET"),
    detectTransports: () => call("/remote-server/transports", "GET"),
    start: (options = {}) => call("/remote-server/start", "POST", options),
    stop: () => call("/remote-server/stop", "POST", {}),
    regeneratePair: () => call("/remote-server/regenerate-pair", "POST", {}),
    setCollabMeta: (meta = {}) => call("/remote-server/collab-meta", "POST", meta),
    pair: (options = {}) => call("/remote-server/pair", "POST", options),
    request: (request = {}) => call("/remote-server/request", "POST", request),
  };
}

export default function SettingsRemoteServer() {
  const { t } = useI18n();
  const nativeBridge =
    typeof window !== "undefined" ? window.vooDesktop?.remoteServer ?? null : null;
  const [loopbackBridge, setLoopbackBridge] = useState(null);
  const desktopBridge = nativeBridge || loopbackBridge;

  useEffect(() => {
    if (nativeBridge || typeof fetch !== "function") return undefined;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`${LOCAL_ENGINE_LOOPBACK}/auth/handshake`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Voo-Client": "desktop-web" },
          body: JSON.stringify({ client: "desktop-web" }),
          signal: AbortSignal.timeout(1500),
        });
        const data = await res.json().catch(() => ({}));
        if (!active || !data?.ok || !data?.token) return;
        const bridge = createLoopbackRemoteServerBridge(data.token);
        const status = await bridge.status().catch(() => null);
        if (active && status?.ok) {
          setLoopbackBridge(bridge);
          setHostStatus(status);
          if (status.mode) setSelectedMode(status.mode);
        }
      } catch {
        // pure web environment without local engine
      }
    })();
    return () => {
      active = false;
    };
  }, [nativeBridge]);

  const [hostStatus, setHostStatus] = useState(null);
  const [selectedMode, setSelectedMode] = useState(VOO_REMOTE_SERVER_MODE.LAN);
  const [hostBusy, setHostBusy] = useState(false);
  const [copiedField, setCopiedField] = useState("");

  const [servers, setServers] = useState(() => listRemoteServers());
  const [activeServerId, setActiveServerId] = useState(() => getActiveRemoteServerId());
  const [addingServer, setAddingServer] = useState(false);
  const [serverInput, setServerInput] = useState("");
  const [pairCodeInput, setPairCodeInput] = useState("");
  const [pairBusy, setPairBusy] = useState(false);
  const [pairError, setPairError] = useState("");
  const remoteCollab = useRemoteCollabState();

  const syncServers = useCallback(() => {
    setServers(listRemoteServers());
    setActiveServerId(getActiveRemoteServerId());
  }, []);

  const refreshHostStatus = useCallback(async () => {
    if (!desktopBridge?.status) return;
    try {
      const status = await desktopBridge.status();
      if (status?.ok) {
        setHostStatus(status);
        if (status.mode) setSelectedMode(status.mode);
      }
    } catch {
      // ignore desktop bridge error
    }
  }, [desktopBridge]);

  useEffect(() => {
    void refreshHostStatus();
  }, [refreshHostStatus]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    window.addEventListener(REMOTE_SERVER_CHANGED_EVENT, syncServers);
    return () => window.removeEventListener(REMOTE_SERVER_CHANGED_EVENT, syncServers);
  }, [syncServers]);

  const copyText = async (field, value) => {
    if (!value) return;
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? "" : prev)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleShare = async () => {
    if (!desktopBridge) return;
    setHostBusy(true);
    try {
      if (hostStatus?.running) {
        await stopRemoteServerCollab();
        const next = await desktopBridge.stop();
        if (next?.ok) {
          setHostStatus(next);
          if (next.mode) setSelectedMode(next.mode);
        }
      } else {
        const next = await desktopBridge.start({ mode: selectedMode });
        if (next?.ok) {
          setHostStatus(next);
          if (next.mode) setSelectedMode(next.mode);
          if (next.collab?.wsLocalUrl) {
            await startRemoteServerCollab({
              wsUrl: next.collab.wsLocalUrl,
              roomId: next.collab.roomId,
              hostToken: next.collab.hostToken,
              guestToken: next.collab.guestToken,
              access: next.collab.access || "edit",
            });
            await refreshHostStatus();
          }
        }
      }
    } finally {
      setHostBusy(false);
    }
  };

  const handleSelectMode = async (mode) => {
    setSelectedMode(mode);
    if (!desktopBridge || !hostStatus?.running) return;
    setHostBusy(true);
    try {
      const next = await desktopBridge.start({ mode });
      if (next?.ok) {
        setHostStatus(next);
        if (next.mode) setSelectedMode(next.mode);
      }
    } finally {
      setHostBusy(false);
    }
  };

  const handleRegeneratePair = async () => {
    if (!desktopBridge?.regeneratePair) return;
    setHostBusy(true);
    try {
      const next = await desktopBridge.regeneratePair();
      if (next?.ok) setHostStatus(next);
    } finally {
      setHostBusy(false);
    }
  };

  const handlePairSubmit = async (event) => {
    event.preventDefault();
    setPairError("");
    setPairBusy(true);
    try {
      const res = await pairWithRemoteServer({
        serverUrl: serverInput,
        pairCode: pairCodeInput,
      });
      if (!res?.ok) {
        setPairError(t(errorKeyForCode(res?.code)));
        return;
      }
      setServerInput("");
      setPairCodeInput("");
      setAddingServer(false);
      syncServers();
      if (res.server?.url && res.server?.token) {
        void joinRemoteServerCollab({
          serverUrl: res.server.url,
          token: res.server.token,
        });
      }
    } finally {
      setPairBusy(false);
    }
  };

  const parsedInput = parseRemoteShareInput(serverInput);
  const inputHasEmbeddedToken = Boolean(parsedInput.token);

  const modeLabelKey =
    MODE_OPTIONS.find((m) => m.id === (hostStatus?.mode || selectedMode))?.labelKey ||
    "settings.remoteServer.modeLan";

  const activeShareUrl = hostStatus?.urls?.shareUrl || "";
  const activeDisplayUrl =
    selectedMode === VOO_REMOTE_SERVER_MODE.CLOUDFLARE
      ? hostStatus?.urls?.cloudflareUrl || hostStatus?.urls?.lanUrl || ""
      : selectedMode === VOO_REMOTE_SERVER_MODE.TAILSCALE
        ? hostStatus?.urls?.tailscaleUrl || hostStatus?.urls?.lanUrl || ""
        : hostStatus?.urls?.lanUrl || "";

  const activeModeIndex = Math.max(
    0,
    MODE_OPTIONS.findIndex((option) => option.id === selectedMode),
  );

  const combinedShareText = [
    activeShareUrl || activeDisplayUrl
      ? `${t("settings.remoteServer.webUrl")}: ${activeShareUrl || activeDisplayUrl}`
      : "",
    hostStatus?.pairCode
      ? `${t("settings.remoteServer.pairCode")}: ${hostStatus.pairCode}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const tailscaleMissing =
    selectedMode === VOO_REMOTE_SERVER_MODE.TAILSCALE &&
    hostStatus?.transports &&
    !hostStatus.transports.tailscale?.available;

  const cloudflareMissing =
    selectedMode === VOO_REMOTE_SERVER_MODE.CLOUDFLARE &&
    (hostStatus?.cloudflareError === "cloudflared_not_installed" ||
      (hostStatus?.transports && !hostStatus.transports.cloudflare?.available));

  const cloudflareFailed =
    selectedMode === VOO_REMOTE_SERVER_MODE.CLOUDFLARE &&
    Boolean(hostStatus?.cloudflareError) &&
    hostStatus.cloudflareError !== "cloudflared_not_installed";

  return (
    <div data-testid="settings-remote-server" className="flex flex-col gap-6">
      <p className="-mt-2 text-xs text-neutral-400">
        {t("settings.remoteServer.subtitle")}
      </p>

      {/* This computer */}
      <section className="flex flex-col gap-2.5">
        <div className="text-[11px] font-medium text-neutral-400">
          {t("settings.remoteServer.thisComputer")}
        </div>

        {desktopBridge ? (
          <div className="flex flex-col gap-3.5 rounded-2xl bg-white/[0.04] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <Laptop size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-neutral-400" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-neutral-100">
                    {hostStatus?.hostName || "VOO Desktop"}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                    {hostStatus?.running && (
                      <span
                        aria-hidden="true"
                        className="inline-block size-1.5 rounded-full bg-[#a7ffd4]"
                      />
                    )}
                    <span>
                      {hostBusy
                        ? t("settings.remoteServer.starting")
                        : hostStatus?.running
                          ? `${t("settings.remoteServer.shared")} · ${t(modeLabelKey)}`
                          : t("settings.remoteServer.notShared")}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={hostBusy}
                onClick={handleToggleShare}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:opacity-50 ${
                  hostStatus?.running
                    ? "bg-white/[0.08] text-neutral-200 hover:bg-white/[0.12]"
                    : "bg-white/[0.08] text-neutral-100 hover:bg-white/[0.14]"
                }`}
              >
                {hostStatus?.running
                  ? t("settings.remoteServer.stopSharing")
                  : t("settings.remoteServer.share")}
              </button>
            </div>

            {hostStatus?.running && (
              <div className="flex flex-col gap-3 border-t border-white/10 pt-3.5">
                {/* Transport selector: LAN / Tailscale / Cloudflare */}
                <div
                  role="tablist"
                  aria-label={t("settings.remoteServer.accessMode")}
                  onKeyDown={(event) =>
                    remoteTransportTabsProps(selectedMode, selectedMode, {
                      onSelect: handleSelectMode,
                    }).onKeyDown(event)
                  }
                  className="relative flex items-center rounded-xl bg-white/[0.04] p-0.5"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0.5 left-0.5 top-0.5 rounded-lg bg-white/[0.12] transition-transform duration-200 ease-out"
                    style={{
                      width: `calc((100% - 4px) / ${MODE_OPTIONS.length})`,
                      transform: `translateX(${activeModeIndex * 100}%)`,
                    }}
                  />
                  {MODE_OPTIONS.map((option) => {
                    const active = selectedMode === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        tabIndex={remoteTransportTabsProps(selectedMode, option.id).tabIndex}
                        disabled={hostBusy}
                        onClick={() => handleSelectMode(option.id)}
                        className={`relative z-10 flex h-7 min-w-0 flex-1 basis-0 items-center justify-center rounded-lg px-2 text-[11px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                          active
                            ? "text-white"
                            : "text-neutral-400 hover:text-neutral-200"
                        }`}
                      >
                        {t(option.labelKey)}
                      </button>
                    );
                  })}
                </div>

                {tailscaleMissing && (
                  <p className="text-[11px] text-neutral-400">
                    {t("settings.remoteServer.tailscaleMissing")}
                  </p>
                )}
                {cloudflareMissing && (
                  <p className="text-[11px] text-neutral-400">
                    {t("settings.remoteServer.cloudflareMissing")}
                  </p>
                )}
                {cloudflareFailed && (
                  <p className="text-[11px] text-neutral-400">
                    {t("settings.remoteServer.cloudflareFailed")}
                  </p>
                )}

                {/* Unified connection info block (Web URL + Pairing code) with single Copy button */}
                {(activeDisplayUrl || hostStatus.pairCode) && (
                  <div className="flex items-start justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5">
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      {activeDisplayUrl && (
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 text-[11px] text-neutral-400">
                            {t("settings.remoteServer.webUrl")}
                          </span>
                          <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-neutral-200">
                            {activeDisplayUrl}
                          </code>
                        </div>
                      )}
                      {hostStatus.pairCode && (
                        <div className="flex items-center gap-2">
                          <span className="shrink-0 text-[11px] text-neutral-400">
                            {t("settings.remoteServer.pairCode")}
                          </span>
                          <code className="font-mono text-xs font-medium tracking-[0.08em] text-neutral-100">
                            {hostStatus.pairCode}
                          </code>
                          <EditorTooltip title={t("settings.remoteServer.refreshCode")}>
                            <button
                              type="button"
                              disabled={hostBusy}
                              onClick={handleRegeneratePair}
                              aria-label={t("settings.remoteServer.refreshCode")}
                              title={t("settings.remoteServer.refreshCode")}
                              className="flex size-5 items-center justify-center rounded-md text-neutral-400 outline-none transition-colors hover:bg-white/[0.08] hover:text-neutral-100 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                            >
                              <RefreshCw size={11} />
                            </button>
                          </EditorTooltip>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="remote-server-copy-all"
                      onClick={() => copyText("all", combinedShareText)}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-white/[0.08] px-2.5 py-1.5 text-[11px] text-neutral-200 outline-none transition-colors hover:bg-white/[0.14] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                    >
                      {copiedField === "all" ? <Check size={12} /> : <Copy size={12} />}
                      <span>
                        {copiedField === "all"
                          ? t("settings.remoteServer.copied")
                          : t("settings.remoteServer.copyCode")}
                      </span>
                    </button>
                  </div>
                )}

                {/* Live canvas collaboration status & access */}
                <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`inline-block size-1.5 rounded-full ${
                        remoteCollab.status === "ready" ? "bg-[#a7ffd4]" : "bg-neutral-500"
                      }`}
                    />
                    <span className="text-[11px] text-neutral-300">
                      {t("settings.remoteServer.collabLabel")}
                    </span>
                    <span className="text-[11px] text-neutral-400">
                      {t("settings.remoteServer.collabOnline", {
                        count:
                          (remoteCollab.session?.peers?.length ?? 0) +
                          (remoteCollab.status === "ready" ? 1 : 0),
                      })}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5">
                    {["edit", "view"].map((level) => {
                      const active = (remoteCollab.access || "edit") === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setRemoteCollabAccess(level)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                            active
                              ? "bg-white/[0.12] text-neutral-100"
                              : "text-neutral-400 hover:text-neutral-200"
                          }`}
                        >
                          {level === "edit"
                            ? t("settings.remoteServer.collabEdit")
                            : t("settings.remoteServer.collabView")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl bg-white/[0.04] p-4 text-xs text-neutral-300">
            {t("settings.remoteServer.desktopOnly")}
          </div>
        )}
      </section>

      {/* Servers */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="text-[11px] font-medium text-neutral-400">
            {t("settings.remoteServer.servers")}
          </div>
          {!addingServer && (
            <button
              type="button"
              onClick={() => {
                setPairError("");
                setAddingServer(true);
              }}
              className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs text-neutral-200 outline-none transition-colors hover:bg-white/[0.12] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            >
              <Plus size={13} />
              <span>{t("settings.remoteServer.addServer")}</span>
            </button>
          )}
        </div>

        {addingServer && (
          <form
            onSubmit={handlePairSubmit}
            className="flex flex-col gap-3 rounded-2xl bg-white/[0.04] p-4"
          >
            <SettingsField label={t("settings.remoteServer.serverUrlLabel")}>
              <input
                type="text"
                value={serverInput}
                onChange={(e) => setServerInput(e.target.value)}
                placeholder={t("settings.remoteServer.serverUrlPlaceholder")}
                className={SETTINGS_INPUT_CLASS}
                autoFocus
              />
            </SettingsField>

            {!inputHasEmbeddedToken && (
              <SettingsField label={t("settings.remoteServer.pairCodeLabel")}>
                <input
                  type="text"
                  value={pairCodeInput}
                  onChange={(e) => setPairCodeInput(e.target.value)}
                  placeholder={t("settings.remoteServer.pairCodePlaceholder")}
                  className={`${SETTINGS_INPUT_CLASS} font-mono uppercase`}
                />
              </SettingsField>
            )}

            {pairError && (
              <p className="text-[11px] text-rose-400">{pairError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setAddingServer(false);
                  setPairError("");
                }}
                className="rounded-lg bg-white/[0.05] px-3 py-1.5 text-xs text-neutral-300 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
              >
                {t("settings.remoteServer.cancel")}
              </button>
              <button
                type="submit"
                disabled={pairBusy || !serverInput.trim()}
                className="rounded-lg bg-[#a7ffd4] px-3.5 py-1.5 text-xs font-medium text-black outline-none transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {pairBusy
                  ? t("settings.remoteServer.connecting")
                  : t("settings.remoteServer.connect")}
              </button>
            </div>
          </form>
        )}

        {servers.length === 0 ? (
          !addingServer && (
            <div className="text-xs text-neutral-400">
              {t("settings.remoteServer.noServers")}
            </div>
          )
        ) : (
          <div className="flex flex-col gap-2">
            {servers.map((server) => {
              const isActive = server.id === activeServerId;
              return (
                <div
                  key={server.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.04] p-4"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Server size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-neutral-400" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-medium text-neutral-100">
                          {server.name}
                        </span>
                        {isActive && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-white">
                            <span
                              aria-hidden="true"
                              className="inline-block size-1.5 rounded-full bg-white"
                            />
                            {t("settings.remoteServer.activeBadge")}
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11px] text-neutral-400">
                        {server.url}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (isActive) {
                          disconnectRemoteServer();
                          void stopRemoteServerCollab();
                        } else {
                          const activated = activateRemoteServer(server.id);
                          if (activated) {
                            void joinRemoteServerCollab({
                              serverUrl: activated.url,
                              token: activated.token,
                            });
                          }
                        }
                      }}
                      className="rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[11px] text-neutral-200 outline-none transition-colors hover:bg-white/[0.12] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                    >
                      {isActive
                        ? t("settings.remoteServer.disconnect")
                        : t("settings.remoteServer.useServer")}
                    </button>
                    <EditorTooltip title={t("settings.remoteServer.remove")}>
                      <button
                        type="button"
                        onClick={() => removeRemoteServer(server.id)}
                        aria-label={t("settings.remoteServer.remove")}
                        title={t("settings.remoteServer.remove")}
                        className="flex size-7 items-center justify-center rounded-lg bg-white/[0.04] text-neutral-400 outline-none transition-colors hover:bg-white/[0.1] hover:text-rose-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                      >
                        <Trash2 size={13} />
                      </button>
                    </EditorTooltip>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
