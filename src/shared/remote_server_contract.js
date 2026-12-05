/**
 * Shared contract for VOO Remote Server (host sharing + client pairing).
 *
 * Pure JS (no Node, Electron, or DOM dependencies) so the Electron main
 * process, preload bridge, renderer client, settings UI, and tests all share
 * one canonical schema.
 */

export const VOO_REMOTE_SERVER_SERVICE = "voo-remote-server";
export const VOO_REMOTE_SERVER_DEFAULT_PORT = 4188;

export const VOO_REMOTE_SERVER_MODE = Object.freeze({
  LAN: "lan",
  TAILSCALE: "tailscale",
  CLOUDFLARE: "cloudflare",
});

export const VOO_REMOTE_SERVER_MODES = Object.freeze([
  VOO_REMOTE_SERVER_MODE.LAN,
  VOO_REMOTE_SERVER_MODE.TAILSCALE,
  VOO_REMOTE_SERVER_MODE.CLOUDFLARE,
]);

export const VOO_REMOTE_SERVER_API_PREFIX = "/api/voo-remote";
export const VOO_REMOTE_ENGINE_PROXY_PREFIX = "/api/voo-remote/engine";
export const VOO_REMOTE_COLLAB_WS_PATH = "/api/voo-remote/collab";
export const VOO_REMOTE_COLLAB_INFO_PATH = "/api/voo-remote/collab/info";

export const VOO_REMOTE_SERVER_IPC_CHANNEL = Object.freeze({
  STATUS: "voo:remote-server-status",
  DETECT_TRANSPORTS: "voo:remote-server-detect-transports",
  START: "voo:remote-server-start",
  STOP: "voo:remote-server-stop",
  REGENERATE_PAIR: "voo:remote-server-regenerate-pair",
  SET_COLLAB_META: "voo:remote-server-set-collab-meta",
  PAIR: "voo:remote-server-pair",
  REQUEST: "voo:remote-server-request",
});

export const VOO_REMOTE_SERVER_SETTING_KEY = Object.freeze({
  SERVERS: "voo.remoteServers",
  ACTIVE_SERVER_ID: "voo.activeRemoteServerId",
  HOST_MODE: "voo.remoteServerHostMode",
});

/**
 * Normalizes a server base URL to `http(s)://host[:port]` without trailing slash.
 * Returns empty string if invalid or not http/https.
 */
export function normaliseRemoteServerUrl(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (!parsed.hostname) return "";
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "";
  }
}

/**
 * Parses either a plain server URL (`http://192.168.1.5:4188`) or a full
 * VOO share link (`https://abc.trycloudflare.com/?remote_pair=<token>&code=XXXX-YYYY`).
 */
export function parseRemoteShareInput(input) {
  const trimmed = String(input ?? "").trim();
  if (!trimmed) return { url: "", token: "", pairCode: "" };
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { url: "", token: "", pairCode: "" };
    }
    const url = `${parsed.protocol}//${parsed.host}`;
    const token =
      parsed.searchParams.get("remote_pair")?.trim() ||
      parsed.searchParams.get("pair_token")?.trim() ||
      "";
    const pairCode =
      parsed.searchParams.get("remote_code")?.trim() ||
      parsed.searchParams.get("code")?.trim() ||
      "";
    return { url, token, pairCode };
  } catch {
    return { url: "", token: "", pairCode: "" };
  }
}

/**
 * Builds the proxied VOO Local Engine base URL on a remote VOO server.
 */
export function buildRemoteEngineEndpoint(serverUrl) {
  const base = normaliseRemoteServerUrl(serverUrl);
  return base ? `${base}${VOO_REMOTE_ENGINE_PROXY_PREFIX}` : "";
}

/**
 * True when `url` targets a VOO Remote Server API or engine proxy path.
 */
export function isRemoteServerApiUrl(url) {
  try {
    const parsed = new URL(String(url ?? ""));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return (
      parsed.pathname === VOO_REMOTE_SERVER_API_PREFIX ||
      parsed.pathname.startsWith(`${VOO_REMOTE_SERVER_API_PREFIX}/`)
    );
  } catch {
    return false;
  }
}

/**
 * Extracts a Cloudflare Quick Tunnel public HTTPS URL from `cloudflared` output.
 */
export function parseCloudflareTunnelUrl(output) {
  const text = String(output ?? "");
  const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
  return match ? match[0].toLowerCase() : "";
}

/**
 * Normalizes a human-typed pairing code (strips spaces/hyphens, uppercases).
 */
export function normalisePairCode(code) {
  return String(code ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/**
 * Formats an 8-character alphanumeric pairing code as `XXXX-XXXX`.
 */
export function formatPairCode(raw) {
  const clean = normalisePairCode(raw);
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

/**
 * Builds the WebSocket collaboration URL for a remote VOO server.
 * Automatically maps `https://` -> `wss://` and `http://` -> `ws://`.
 */
export function buildRemoteCollabWsUrl(serverUrl) {
  const base = normaliseRemoteServerUrl(serverUrl);
  if (!base) return "";
  const wsBase = base.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
  return `${wsBase}${VOO_REMOTE_COLLAB_WS_PATH}`;
}

/**
 * Builds a shareable browser URL that auto-pairs the opening browser tab.
 */
export function buildRemoteShareUrl(baseUrl, shareToken) {
  const normalized = normaliseRemoteServerUrl(baseUrl);
  if (!normalized) return "";
  if (!shareToken) return normalized;
  return `${normalized}/?remote_pair=${encodeURIComponent(shareToken)}`;
}
