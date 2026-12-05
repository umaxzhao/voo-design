/**
 * Renderer/shared client for pairing with and routing models to a Remote VOO Server.
 *
 * Works identically in VOO Desktop (Electron) and Web browsers (including when
 * opened directly from a shared host URL with `/?remote_pair=<token>`).
 */

import {
  VOO_REMOTE_SERVER_API_PREFIX,
  VOO_REMOTE_SERVER_SETTING_KEY,
  buildRemoteEngineEndpoint,
  normaliseRemoteServerUrl,
  parseRemoteShareInput,
} from "./remote_server_contract.js";

export const REMOTE_SERVER_CHANGED_EVENT = "voo:remote-server-changed";

function getStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function emitChange() {
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent(REMOTE_SERVER_CHANGED_EVENT));
    }
  } catch {
    // non-browser environment
  }
}

function makeServerId(url) {
  return `srv_${normaliseRemoteServerUrl(url).replace(/[^a-z0-9]+/gi, "_").toLowerCase()}`;
}

export function listRemoteServers() {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(VOO_REMOTE_SERVER_SETTING_KEY.SERVERS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.url === "string" &&
        typeof item.token === "string" &&
        item.url.length > 0 &&
        item.token.length > 0,
    );
  } catch {
    return [];
  }
}

function saveRemoteServers(servers) {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(VOO_REMOTE_SERVER_SETTING_KEY.SERVERS, JSON.stringify(servers));
  } catch {
    // ignore storage quota errors
  }
}

export function getActiveRemoteServerId() {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const id = storage.getItem(VOO_REMOTE_SERVER_SETTING_KEY.ACTIVE_SERVER_ID);
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function getActiveRemoteServer() {
  const activeId = getActiveRemoteServerId();
  if (!activeId) return null;
  return listRemoteServers().find((s) => s.id === activeId) ?? null;
}

export function getActiveRemoteEngineEndpoint() {
  const active = getActiveRemoteServer();
  return active ? buildRemoteEngineEndpoint(active.url) : null;
}

export function getActiveRemoteServerToken(targetUrl = "") {
  const active = getActiveRemoteServer();
  if (!active) return null;
  if (!targetUrl) return active.token;
  const activeBase = normaliseRemoteServerUrl(active.url);
  if (activeBase && String(targetUrl).startsWith(activeBase)) {
    return active.token;
  }
  const match = listRemoteServers().find((s) => {
    const base = normaliseRemoteServerUrl(s.url);
    return base && String(targetUrl).startsWith(base);
  });
  return match?.token ?? null;
}

/**
 * True when `url` belongs to a paired remote VOO server's `/api/voo-remote/*` endpoints.
 */
export function isPairedRemoteServerUrl(url) {
  try {
    const parsed = new URL(String(url ?? ""));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (
      parsed.pathname !== VOO_REMOTE_SERVER_API_PREFIX &&
      !parsed.pathname.startsWith(`${VOO_REMOTE_SERVER_API_PREFIX}/`)
    ) {
      return false;
    }
    const origin = `${parsed.protocol}//${parsed.host}`;
    return listRemoteServers().some(
      (server) => normaliseRemoteServerUrl(server.url) === origin,
    );
  } catch {
    return false;
  }
}

export function upsertRemoteServer(entry, { activate = true } = {}) {
  const url = normaliseRemoteServerUrl(entry?.url);
  const token = String(entry?.token ?? "").trim();
  if (!url || !token) return null;

  const id = entry?.id || makeServerId(url);
  const existing = listRemoteServers();
  const prev = existing.find((s) => s.id === id || normaliseRemoteServerUrl(s.url) === url);
  const nextRecord = {
    id: prev?.id || id,
    name: String(entry?.name || prev?.name || new URL(url).host),
    url,
    token,
    mode: entry?.mode || prev?.mode || null,
    pairedAt: prev?.pairedAt || new Date().toISOString(),
    lastConnectedAt: new Date().toISOString(),
  };

  const nextList = [
    nextRecord,
    ...existing.filter((s) => s.id !== nextRecord.id && normaliseRemoteServerUrl(s.url) !== url),
  ];
  saveRemoteServers(nextList);

  if (activate) {
    const storage = getStorage();
    storage?.setItem(VOO_REMOTE_SERVER_SETTING_KEY.ACTIVE_SERVER_ID, nextRecord.id);
  }
  emitChange();
  return nextRecord;
}

export function activateRemoteServer(serverId) {
  const storage = getStorage();
  if (!storage) return null;
  const target = listRemoteServers().find((s) => s.id === serverId) ?? null;
  if (!target) return null;
  storage.setItem(VOO_REMOTE_SERVER_SETTING_KEY.ACTIVE_SERVER_ID, target.id);
  emitChange();
  return target;
}

export function disconnectRemoteServer() {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(VOO_REMOTE_SERVER_SETTING_KEY.ACTIVE_SERVER_ID);
  emitChange();
}

export function removeRemoteServer(serverId) {
  const current = listRemoteServers();
  const next = current.filter((s) => s.id !== serverId);
  saveRemoteServers(next);
  if (getActiveRemoteServerId() === serverId) {
    getStorage()?.removeItem(VOO_REMOTE_SERVER_SETTING_KEY.ACTIVE_SERVER_ID);
  }
  emitChange();
}

/**
 * Pairs with a remote VOO server using either:
 *  - a full share link (`https://.../?remote_pair=<token>` or `?code=XXXX-YYYY`)
 *  - or an explicit `(serverUrl, pairCode)`.
 */
export async function pairWithRemoteServer({
  serverUrl,
  pairCode = "",
  token = "",
  clientName = "VOO Client",
  activate = true,
  fetch: fetchImpl,
} = {}) {
  const parsed = parseRemoteShareInput(serverUrl);
  const targetUrl = parsed.url;
  const effectiveCode = String(pairCode || parsed.pairCode || "").trim();
  const effectiveToken = String(token || parsed.token || "").trim();

  if (!targetUrl) {
    return { ok: false, code: "remoteServer.invalidUrl" };
  }
  if (!effectiveCode && !effectiveToken) {
    return { ok: false, code: "remoteServer.pairCodeRequired" };
  }

  const desktopPair =
    typeof window !== "undefined" && !fetchImpl
      ? window.vooDesktop?.remoteServer?.pair
      : null;

  let result;
  if (desktopPair) {
    result = await desktopPair({
      serverUrl: targetUrl,
      pairCode: effectiveCode,
      token: effectiveToken,
      clientName,
    });
  } else {
    const doFetch = fetchImpl || globalThis.fetch;
    try {
      const resp = await doFetch(`${targetUrl}${VOO_REMOTE_SERVER_API_PREFIX}/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pairCode: effectiveCode,
          token: effectiveToken,
          clientName,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok || !data?.token) {
        result = {
          ok: false,
          code:
            resp.status === 401
              ? "remoteServer.invalidPairCode"
              : "remoteServer.pairFailed",
          detail: data?.error || `HTTP ${resp.status}`,
        };
      } else {
        result = {
          ok: true,
          url: targetUrl,
          token: data.token,
          engineEndpoint: buildRemoteEngineEndpoint(targetUrl),
          server: {
            name: data.server?.name || new URL(targetUrl).host,
            mode: data.server?.mode || null,
          },
        };
      }
    } catch (error) {
      result = {
        ok: false,
        code: "remoteServer.unreachable",
        detail: String(error?.message || error),
      };
    }
  }

  if (!result?.ok) return result;

  const saved = upsertRemoteServer(
    {
      url: result.url || targetUrl,
      token: result.token,
      name: result.server?.name,
      mode: result.server?.mode,
    },
    { activate },
  );

  return {
    ok: true,
    server: saved,
    engineEndpoint: buildRemoteEngineEndpoint(saved.url),
  };
}

/**
 * Auto-pairs a browser tab opened directly from a host's shared URL
 * (e.g. `https://xxx.trycloudflare.com/?remote_pair=<token>`).
 * Strips the sensitive query parameter from the address bar once paired.
 */
export async function bootstrapRemoteServerFromLocation({ fetch: fetchImpl } = {}) {
  if (typeof window === "undefined" || !window.location?.search) return null;
  const params = new URLSearchParams(window.location.search);
  const pairToken = params.get("remote_pair")?.trim() || "";
  const pairCode = params.get("remote_code")?.trim() || "";
  if (!pairToken && !pairCode) return null;

  const origin = normaliseRemoteServerUrl(window.location.origin);
  if (!origin) return null;

  const res = await pairWithRemoteServer({
    serverUrl: origin,
    token: pairToken,
    pairCode,
    clientName: "Web Browser",
    activate: true,
    fetch: fetchImpl,
  });

  // Clean token/code from address bar so it isn't leaked in screenshots or history
  try {
    params.delete("remote_pair");
    params.delete("remote_code");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash || ""}`;
    window.history.replaceState({}, "", cleanUrl);
  } catch {
    // ignore history errors in restricted frames
  }

  return res;
}
