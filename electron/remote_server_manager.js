/**
 * Electron Remote VOO Server & Tunnel Manager.
 *
 * Shares this computer's VOO Design web editor (`dist/`) and its VOO Local
 * Engine (all local models: LLM, image, video, 3D, matting, repair, upscale,
 * vectorize) over:
 *  - LAN (`http://<lan-ip>:4188`)
 *  - Tailscale (`http://<tailscale-ip-or-dns>:4188`)
 *  - Cloudflare Tunnel (`https://<id>.trycloudflare.com` via `cloudflared`)
 *
 * Remote browsers can open the shared URL directly (auto-paired via
 * `/?remote_pair=<token>`), and other VOO Design clients can pair via URL +
 * pairing code so every model runs on this host computer.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createRoomId } from "../src/canvas/collab/room.js";
import { isAuthorizedSender } from "./ipc_auth.js";
import {
  VOO_REMOTE_COLLAB_INFO_PATH,
  VOO_REMOTE_COLLAB_WS_PATH,
  VOO_REMOTE_ENGINE_PROXY_PREFIX,
  VOO_REMOTE_SERVER_API_PREFIX,
  VOO_REMOTE_SERVER_DEFAULT_PORT,
  VOO_REMOTE_SERVER_IPC_CHANNEL,
  VOO_REMOTE_SERVER_MODE,
  VOO_REMOTE_SERVER_MODES,
  VOO_REMOTE_SERVER_SERVICE,
  buildRemoteEngineEndpoint,
  buildRemoteShareUrl,
  formatPairCode,
  isRemoteServerApiUrl,
  normalisePairCode,
  normaliseRemoteServerUrl,
  parseCloudflareTunnelUrl,
} from "../src/shared/remote_server_contract.js";
import { VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT } from "../src/shared/local_engine_contract.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, "../dist");

const PAIR_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const COLLAB_PEER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const COLLAB_MAX_PAYLOAD = 1024 * 1024;

function generateCollabToken() {
  return crypto.randomBytes(16).toString("base64url");
}

const MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".txt": "text/plain; charset=utf-8",
};

function generatePairCode() {
  const bytes = crypto.randomBytes(8);
  let raw = "";
  for (let i = 0; i < 8; i += 1) {
    raw += PAIR_CODE_ALPHABET[bytes[i] % PAIR_CODE_ALPHABET.length];
  }
  return formatPairCode(raw);
}

function generateToken() {
  return crypto.randomBytes(24).toString("hex");
}

function safeCompareStrings(a, b) {
  const left = Buffer.from(String(a ?? ""), "utf8");
  const right = Buffer.from(String(b ?? ""), "utf8");
  if (left.length !== right.length || left.length === 0) return false;
  return crypto.timingSafeEqual(left, right);
}

function execFileAsync(cmd, args, { timeout = 2500, env = process.env } = {}) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout, env }, (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          code: error?.code ?? 0,
        });
      });
    } catch (error) {
      resolve({ ok: false, stdout: "", stderr: String(error), code: -1 });
    }
  });
}

function isPrivateLanIpv4(ip) {
  if (!ip || typeof ip !== "string") return false;
  if (ip.startsWith("192.168.") || ip.startsWith("10.")) return true;
  const parts = ip.split(".").map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
    return true;
  }
  return false;
}

function isTailscaleCgnatIpv4(ip) {
  if (!ip || typeof ip !== "string") return false;
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

export function listLanIpv4Addresses(networkInterfaces = os.networkInterfaces) {
  const map = typeof networkInterfaces === "function" ? networkInterfaces() : {};
  const found = [];
  for (const [ifaceName, entries] of Object.entries(map || {})) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const family = entry?.family;
      if ((family === "IPv4" || family === 4) && !entry.internal && entry.address) {
        if (isTailscaleCgnatIpv4(entry.address)) continue;
        found.push({
          iface: ifaceName,
          address: entry.address,
          priority: isPrivateLanIpv4(entry.address)
            ? ifaceName.startsWith("en") || ifaceName.startsWith("eth") || ifaceName.startsWith("wl")
              ? 0
              : 1
            : 2,
        });
      }
    }
  }
  found.sort((a, b) => a.priority - b.priority);
  return [...new Set(found.map((item) => item.address))];
}

function resolveBinaryPath(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (path.isAbsolute(candidate)) {
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        // try next
      }
    }
  }
  return null;
}

async function defaultDetectTailscale(env = process.env) {
  const candidates = [
    resolveBinaryPath([
      "/opt/homebrew/bin/tailscale",
      "/usr/local/bin/tailscale",
      "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
      "/usr/bin/tailscale",
    ]),
    "tailscale",
  ].filter(Boolean);

  for (const bin of candidates) {
    const statusRes = await execFileAsync(bin, ["status", "--json"], {
      timeout: 2500,
      env,
    });
    if (statusRes.ok && statusRes.stdout.trim()) {
      try {
        const parsed = JSON.parse(statusRes.stdout);
        const ips = Array.isArray(parsed?.TailscaleIPs)
          ? parsed.TailscaleIPs
          : Array.isArray(parsed?.Self?.TailscaleIPs)
            ? parsed.Self.TailscaleIPs
            : [];
        const ipv4 = ips.find((ip) => typeof ip === "string" && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) || "";
        const dnsName = String(parsed?.Self?.DNSName || "").replace(/\.$/, "");
        const running = parsed?.BackendState === "Running" && Boolean(ipv4 || dnsName);
        return {
          installed: true,
          available: running,
          backendState: parsed?.BackendState || null,
          ip: ipv4 || null,
          dnsName: dnsName || null,
          binary: bin,
        };
      } catch {
        // fall through to `tailscale ip -4`
      }
    }
    const ipRes = await execFileAsync(bin, ["ip", "-4"], { timeout: 2000, env });
    if (ipRes.ok) {
      const ip = ipRes.stdout.trim().split(/\s+/)[0] || "";
      if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
        return {
          installed: true,
          available: true,
          backendState: "Running",
          ip,
          dnsName: null,
          binary: bin,
        };
      }
    }
    if (statusRes.code !== "ENOENT" && ipRes.code !== "ENOENT") {
      return {
        installed: true,
        available: false,
        backendState: "Stopped",
        ip: null,
        dnsName: null,
        binary: bin,
      };
    }
  }

  return {
    installed: false,
    available: false,
    backendState: null,
    ip: null,
    dnsName: null,
    binary: null,
  };
}

async function defaultDetectCloudflared(env = process.env) {
  const direct = resolveBinaryPath([
    env.VOO_CLOUDFLARED_PATH,
    "/opt/homebrew/bin/cloudflared",
    "/usr/local/bin/cloudflared",
    "/usr/bin/cloudflared",
  ]);
  if (direct) {
    return { installed: true, available: true, binary: direct };
  }
  const whichCmd = process.platform === "win32" ? "where" : "which";
  const res = await execFileAsync(whichCmd, ["cloudflared"], { timeout: 2000, env });
  const found = res.ok ? res.stdout.trim().split(/\r?\n/)[0]?.trim() : "";
  if (found) {
    return { installed: true, available: true, binary: found };
  }
  return { installed: false, available: false, binary: null };
}

function readRequestBody(req, maxBytes = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("request_body_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function writeCorsHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Voo-Client, X-Voo-Pair-Code",
  );
  res.setHeader("Access-Control-Allow-Private-Network", "true");
}

function writeJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function resolveFriendlyHostName() {
  try {
    return os.hostname().replace(/\.local$/i, "") || "VOO Desktop";
  } catch {
    return "VOO Desktop";
  }
}

export function createRemoteServerManager({
  app = {},
  env = process.env,
  distDir = DEFAULT_DIST_DIR,
  port: defaultPort = VOO_REMOTE_SERVER_DEFAULT_PORT,
  hostName = resolveFriendlyHostName(),
  getLocalEngineManager = () => null,
  fetchImpl = globalThis.fetch,
  networkInterfaces = os.networkInterfaces,
  detectTailscale = defaultDetectTailscale,
  detectCloudflared = defaultDetectCloudflared,
  spawnImpl = spawn,
} = {}) {
  let httpServer = null;
  let wsServer = null;
  let listeningPort = null;
  let activeMode = VOO_REMOTE_SERVER_MODE.LAN;
  let shareToken = generateToken();
  let pairCode = generatePairCode();
  const pairedTokens = new Set();
  let cloudflareProcess = null;
  let cloudflareUrl = null;
  let cloudflareError = null;
  let cachedTransports = null;
  let startedAt = null;

  // Host-centered real-time collaboration state
  let collabRoomId = createRoomId();
  let collabHostToken = generateCollabToken();
  let collabGuestToken = generateCollabToken();
  let collabOwnerKey = null;
  let collabAccess = "edit";
  const collabPeers = new Map();

  function wsSend(socket, payload) {
    if (socket?.readyState === 1) {
      socket.send(JSON.stringify({ ...payload, v: 1 }));
    }
  }

  function hasCollabHost() {
    for (const peer of collabPeers.values()) {
      if (peer.member?.host) return true;
    }
    return false;
  }

  function leaveCollabPeer(socket) {
    const member = socket.member;
    if (!member) return;
    socket.member = null;
    if (collabPeers.get(member.peerId) === socket) {
      collabPeers.delete(member.peerId);
    }
    if (member.host) {
      for (const peer of collabPeers.values()) {
        try {
          peer.close(1008);
        } catch {
          // ignore
        }
      }
      collabPeers.clear();
      return;
    }
    const roster = [...collabPeers.keys()];
    for (const peer of collabPeers.values()) {
      wsSend(peer, { t: "roster", peers: roster });
    }
  }

  function attachCollabWebSocket(srv) {
    const wss = new WebSocketServer({
      noServer: true,
      maxPayload: COLLAB_MAX_PAYLOAD,
    });
    wss.on("error", () => {});

    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        let message;
        try {
          message = JSON.parse(String(raw));
        } catch {
          socket.close(1007);
          return;
        }
        if (!message || message.v !== 1) {
          socket.close(1008);
          return;
        }

        if (message.t === "join") {
          const isHost = safeCompareStrings(message.token, collabHostToken);
          const isGuest =
            !isHost &&
            (safeCompareStrings(message.token, collabGuestToken) ||
              isValidBearerToken(message.token));
          if (
            socket.member ||
            message.room !== collabRoomId ||
            !COLLAB_PEER_ID_RE.test(String(message.peerId ?? "")) ||
            (!isHost && !isGuest) ||
            collabPeers.has(message.peerId) ||
            (isHost && hasCollabHost()) ||
            (!isHost && !hasCollabHost())
          ) {
            socket.close(1008);
            return;
          }
          wsSend(socket, { t: "roster", peers: [...collabPeers.keys()] });
          collabPeers.set(message.peerId, socket);
          socket.member = { room: collabRoomId, peerId: message.peerId, host: isHost };
          const roster = [...collabPeers.keys()];
          for (const [peerId, peer] of collabPeers) {
            if (peerId !== message.peerId) {
              wsSend(peer, { t: "roster", peers: roster });
            }
          }
          return;
        }

        if (message.t === "access") {
          if (!socket.member?.host || !["view", "edit"].includes(message.access)) {
            socket.close(1008);
            return;
          }
          collabAccess = message.access;
          return;
        }

        if (
          message.t !== "signal" ||
          !socket.member ||
          !COLLAB_PEER_ID_RE.test(String(message.to ?? "")) ||
          !message.data ||
          typeof message.data !== "object"
        ) {
          socket.close(1008);
          return;
        }

        let data = message.data;
        if (typeof data.text === "string") {
          let wire;
          try {
            wire = JSON.parse(data.text);
          } catch {
            socket.close(1007);
            return;
          }
          if (
            !socket.member.host &&
            collabAccess === "view" &&
            !["hello", "cursor", "docRequest", "blobWant", "blobWantOriginal", "bye"].includes(
              wire?.t,
            )
          ) {
            return;
          }
          if (wire?.t === "hello") {
            wire.access = collabAccess;
            if (!socket.member.host) wire.readOnly = collabAccess === "view";
            data = { text: JSON.stringify(wire) };
          }
        } else if (typeof data.binary !== "string" || (!socket.member.host && collabAccess === "view")) {
          return;
        }

        const target = collabPeers.get(message.to);
        if (target) {
          wsSend(target, {
            t: "signal",
            to: message.to,
            from: socket.member.peerId,
            data,
          });
        }
      });

      socket.on("close", () => leaveCollabPeer(socket));
      socket.on("error", () => leaveCollabPeer(socket));
    });

    srv.on("upgrade", (req, socket, head) => {
      try {
        const parsed = new URL(req.url || "/", "http://127.0.0.1");
        if (parsed.pathname !== VOO_REMOTE_COLLAB_WS_PATH) {
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req);
        });
      } catch {
        socket.destroy();
      }
    });

    return wss;
  }

  function isValidBearerToken(candidate) {
    if (!candidate || typeof candidate !== "string") return false;
    if (safeCompareStrings(candidate, shareToken)) return true;
    for (const token of pairedTokens) {
      if (safeCompareStrings(candidate, token)) return true;
    }
    return false;
  }

  function extractAuthToken(req, parsedUrl) {
    const authHeader = String(req.headers.authorization || "");
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      return authHeader.slice(7).trim();
    }
    // Allow `?token=` on GET asset requests so browsers can load remote ONNX/WASM/image URLs
    if (req.method === "GET") {
      const q = parsedUrl.searchParams.get("token");
      if (q) return q.trim();
    }
    return "";
  }

  async function detectTransports() {
    const lanIps = listLanIpv4Addresses(networkInterfaces);
    const [tailscale, cloudflare] = await Promise.all([
      detectTailscale(env).catch(() => ({
        installed: false,
        available: false,
        ip: null,
        dnsName: null,
        binary: null,
      })),
      detectCloudflared(env).catch(() => ({
        installed: false,
        available: false,
        binary: null,
      })),
    ]);
    cachedTransports = {
      lan: {
        available: lanIps.length > 0,
        ip: lanIps[0] || "127.0.0.1",
        ips: lanIps,
      },
      tailscale,
      cloudflare,
    };
    return cachedTransports;
  }

  function buildAccessUrls(portValue, transports) {
    const p = portValue || defaultPort;
    const lanIp = transports?.lan?.ip || "127.0.0.1";
    const lanUrl = `http://${lanIp}:${p}`;
    const tailscaleHost = transports?.tailscale?.dnsName || transports?.tailscale?.ip || "";
    const tailscaleUrl = tailscaleHost ? `http://${tailscaleHost}:${p}` : null;
    const cfUrl = cloudflareUrl || null;
    let primaryUrl = lanUrl;
    if (activeMode === VOO_REMOTE_SERVER_MODE.CLOUDFLARE && cfUrl) {
      primaryUrl = cfUrl;
    } else if (activeMode === VOO_REMOTE_SERVER_MODE.TAILSCALE && tailscaleUrl) {
      primaryUrl = tailscaleUrl;
    }
    return {
      primaryUrl,
      shareUrl: buildRemoteShareUrl(primaryUrl, shareToken),
      lanUrl,
      tailscaleUrl,
      cloudflareUrl: cfUrl,
      localUrl: `http://127.0.0.1:${p}`,
    };
  }

  async function stopCloudflareTunnel() {
    const proc = cloudflareProcess;
    cloudflareProcess = null;
    cloudflareUrl = null;
    cloudflareError = null;
    if (proc && !proc.killed) {
      try {
        proc.kill("SIGTERM");
      } catch {
        // ignore
      }
    }
  }

  async function startCloudflareTunnel(portValue, binaryPath) {
    await stopCloudflareTunnel();
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      let child;
      try {
        child = spawnImpl(
          binaryPath,
          ["tunnel", "--url", `http://127.0.0.1:${portValue}`, "--no-autoupdate"],
          { env, stdio: ["ignore", "pipe", "pipe"] },
        );
      } catch (error) {
        cloudflareError = String(error?.message || error);
        finish({ ok: false, error: cloudflareError });
        return;
      }

      cloudflareProcess = child;

      const onOutput = (chunk) => {
        const text = String(chunk ?? "");
        const url = parseCloudflareTunnelUrl(text);
        if (url) {
          cloudflareUrl = url;
          cloudflareError = null;
          finish({ ok: true, url });
        }
      };

      child.stdout?.on("data", onOutput);
      child.stderr?.on("data", onOutput);

      child.on("error", (error) => {
        cloudflareError = String(error?.message || error);
        if (cloudflareProcess === child) cloudflareProcess = null;
        finish({ ok: false, error: cloudflareError });
      });

      child.on("exit", (code) => {
        if (cloudflareProcess === child) cloudflareProcess = null;
        if (!settled) {
          cloudflareError = `cloudflared_exited_${code ?? "unknown"}`;
          finish({ ok: false, error: cloudflareError });
        }
      });

      const timer = setTimeout(() => {
        if (!settled) {
          cloudflareError = "cloudflare_tunnel_timeout";
          finish({ ok: false, error: cloudflareError });
        }
      }, 15000);
    });
  }

  async function resolveLocalEngineTarget() {
    const engineManager = getLocalEngineManager?.();
    if (engineManager) {
      try {
        const status = await engineManager.getStatus();
        if (status?.serving) {
          return {
            endpoint: status.endpoint || VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
            token: status.token || null,
          };
        }
        const started = await engineManager.ensureRunning();
        if (started?.serving) {
          return {
            endpoint: started.endpoint || VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
            token: started.token || null,
          };
        }
      } catch {
        // fall through to default endpoint
      }
    }
    return {
      endpoint: env.VOO_LOCAL_ENGINE_ENDPOINT || VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
      token: null,
    };
  }

  async function handleEngineProxy(req, res, parsedUrl) {
    const token = extractAuthToken(req, parsedUrl);
    if (!isValidBearerToken(token)) {
      writeJson(res, 401, { ok: false, error: "unauthorized" });
      return;
    }

    const upstreamPath =
      parsedUrl.pathname.slice(VOO_REMOTE_ENGINE_PROXY_PREFIX.length) || "/";
    const upstreamQuery = new URLSearchParams(parsedUrl.searchParams);
    upstreamQuery.delete("token");
    const qs = upstreamQuery.toString();
    const { endpoint, token: localToken } = await resolveLocalEngineTarget();
    const targetUrl = `${String(endpoint).replace(/\/+$/, "")}${upstreamPath}${qs ? `?${qs}` : ""}`;

    const headers = {};
    if (req.headers["content-type"]) {
      headers["Content-Type"] = req.headers["content-type"];
    }
    if (req.headers["x-voo-client"]) {
      headers["X-Voo-Client"] = req.headers["x-voo-client"];
    }
    if (localToken) {
      headers.Authorization = `Bearer ${localToken}`;
    }

    let body;
    if (req.method !== "GET" && req.method !== "HEAD") {
      try {
        const buf = await readRequestBody(req);
        if (buf.length > 0) body = buf;
      } catch (error) {
        writeJson(res, 413, { ok: false, error: String(error?.message || "body_error") });
        return;
      }
    }

    try {
      const upstream = await fetchImpl(targetUrl, {
        method: req.method,
        headers,
        body,
      });
      const responseBuf = Buffer.from(await upstream.arrayBuffer());
      const contentType =
        upstream.headers.get("content-type") || "application/octet-stream";
      res.writeHead(upstream.status, {
        "Content-Type": contentType,
        "Content-Length": responseBuf.length,
        "Cache-Control": "no-store",
      });
      res.end(responseBuf);
    } catch (error) {
      writeJson(res, 502, {
        ok: false,
        error: "local_engine_unreachable",
        detail: String(error?.message || error),
      });
    }
  }

  function serveStaticWebEditor(req, res, parsedUrl) {
    if (!distDir || !fs.existsSync(distDir)) {
      writeJson(res, 503, {
        ok: false,
        error: "editor_dist_missing",
        detail: "Build the web editor (`npm run build`) to enable remote browser access.",
      });
      return;
    }

    const decodedPath = (() => {
      try {
        return decodeURIComponent(parsedUrl.pathname || "/");
      } catch {
        return "/";
      }
    })();

    const cleanRel = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
    const resolvedDist = path.resolve(distDir);
    let filePath = path.resolve(resolvedDist, cleanRel);

    // Prevent path traversal outside distDir
    if (!filePath.startsWith(resolvedDist + path.sep) && filePath !== resolvedDist) {
      writeJson(res, 403, { ok: false, error: "forbidden" });
      return;
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA fallback to index.html for routes without an extension
      if (!path.extname(cleanRel)) {
        filePath = path.join(resolvedDist, "index.html");
      } else {
        writeJson(res, 404, { ok: false, error: "not_found" });
        return;
      }
    }

    if (!fs.existsSync(filePath)) {
      writeJson(res, 404, { ok: false, error: "not_found" });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || "application/octet-stream";
    try {
      const stat = fs.statSync(filePath);
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": stat.size,
        "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    } catch {
      writeJson(res, 500, { ok: false, error: "read_failed" });
    }
  }

  async function handleHttpRequest(req, res) {
    writeCorsHeaders(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    if (pathname === `${VOO_REMOTE_SERVER_API_PREFIX}/info` && req.method === "GET") {
      const engineManager = getLocalEngineManager?.();
      const engineStatus = engineManager
        ? await engineManager.getStatus().catch(() => null)
        : null;
      writeJson(res, 200, {
        ok: true,
        service: VOO_REMOTE_SERVER_SERVICE,
        hostName,
        mode: activeMode,
        version: app?.getVersion?.() || "0.0.0",
        requiresPairing: true,
        engineServing: Boolean(engineStatus?.serving),
        modelsCount: Array.isArray(engineStatus?.models)
          ? engineStatus.models.filter((m) => m?.installed).length
          : 0,
      });
      return;
    }

    if (pathname === `${VOO_REMOTE_SERVER_API_PREFIX}/pair` && req.method === "POST") {
      let body = {};
      try {
        const raw = await readRequestBody(req, 64 * 1024);
        body = raw.length ? JSON.parse(raw.toString("utf8")) : {};
      } catch {
        writeJson(res, 400, { ok: false, error: "invalid_json" });
        return;
      }

      const providedCode = normalisePairCode(body?.pairCode);
      const expectedCode = normalisePairCode(pairCode);
      const providedToken = String(body?.token || "").trim();

      const validByCode = providedCode.length >= 6 && safeCompareStrings(providedCode, expectedCode);
      const validByToken = providedToken.length >= 16 && isValidBearerToken(providedToken);

      if (!validByCode && !validByToken) {
        writeJson(res, 401, { ok: false, error: "invalid_pair_code" });
        return;
      }

      const issuedToken = validByToken ? providedToken : generateToken();
      pairedTokens.add(issuedToken);

      writeJson(res, 200, {
        ok: true,
        service: VOO_REMOTE_SERVER_SERVICE,
        token: issuedToken,
        server: {
          name: hostName,
          mode: activeMode,
        },
      });
      return;
    }

    if (pathname === VOO_REMOTE_COLLAB_INFO_PATH && req.method === "GET") {
      const token = extractAuthToken(req, parsedUrl);
      if (!isValidBearerToken(token)) {
        writeJson(res, 401, { ok: false, error: "unauthorized" });
        return;
      }
      writeJson(res, 200, {
        ok: true,
        active: Boolean(collabOwnerKey && hasCollabHost()),
        roomId: collabRoomId,
        guestToken: collabGuestToken,
        ownerKey: collabOwnerKey,
        access: collabAccess,
        peersCount: collabPeers.size,
        wsPath: VOO_REMOTE_COLLAB_WS_PATH,
      });
      return;
    }

    if (
      pathname === VOO_REMOTE_ENGINE_PROXY_PREFIX ||
      pathname.startsWith(`${VOO_REMOTE_ENGINE_PROXY_PREFIX}/`)
    ) {
      await handleEngineProxy(req, res, parsedUrl);
      return;
    }

    if (req.method === "GET" || req.method === "HEAD") {
      serveStaticWebEditor(req, res, parsedUrl);
      return;
    }

    writeJson(res, 404, { ok: false, error: "not_found" });
  }

  async function getStatus() {
    const transports = cachedTransports || (await detectTransports());
    const running = Boolean(httpServer && listeningPort);
    const urls = running ? buildAccessUrls(listeningPort, transports) : null;
    return {
      ok: true,
      running,
      hostName,
      mode: activeMode,
      port: listeningPort || defaultPort,
      pairCode: running ? pairCode : null,
      shareToken: running ? shareToken : null,
      urls,
      cloudflareError,
      startedAt,
      pairedClientsCount: pairedTokens.size,
      collab: running
        ? {
            active: Boolean(collabOwnerKey && hasCollabHost()),
            roomId: collabRoomId,
            hostToken: collabHostToken,
            guestToken: collabGuestToken,
            ownerKey: collabOwnerKey,
            access: collabAccess,
            hostConnected: hasCollabHost(),
            peersCount: collabPeers.size,
            wsLocalUrl: `ws://127.0.0.1:${listeningPort}${VOO_REMOTE_COLLAB_WS_PATH}`,
          }
        : null,
      transports,
    };
  }

  async function start({ mode = activeMode, port = defaultPort } = {}) {
    const nextMode = VOO_REMOTE_SERVER_MODES.includes(mode)
      ? mode
      : VOO_REMOTE_SERVER_MODE.LAN;
    activeMode = nextMode;
    cloudflareError = null;

    const transports = await detectTransports();

    // Ensure local engine is running so remote clients immediately see this machine's models.
    const engineManager = getLocalEngineManager?.();
    if (engineManager?.ensureRunning) {
      await engineManager.ensureRunning().catch(() => {});
    }

    // Start HTTP server if not already listening
    if (!httpServer) {
      await new Promise((resolve, reject) => {
        const srv = http.createServer((req, res) => {
          void handleHttpRequest(req, res);
        });
        srv.once("error", reject);
        srv.listen(port, "0.0.0.0", () => {
          srv.removeListener("error", reject);
          httpServer = srv;
          wsServer = attachCollabWebSocket(srv);
          const addr = srv.address();
          listeningPort = typeof addr === "object" && addr ? addr.port : port;
          startedAt = new Date().toISOString();
          resolve();
        });
      });
    }

    // Handle mode-specific tunnel
    if (activeMode === VOO_REMOTE_SERVER_MODE.CLOUDFLARE) {
      if (!transports.cloudflare.available || !transports.cloudflare.binary) {
        cloudflareError = "cloudflared_not_installed";
      } else if (!cloudflareUrl) {
        await startCloudflareTunnel(listeningPort, transports.cloudflare.binary);
      }
    } else {
      await stopCloudflareTunnel();
    }

    return await getStatus();
  }

  async function stop() {
    await stopCloudflareTunnel();
    if (wsServer) {
      const wss = wsServer;
      wsServer = null;
      collabPeers.clear();
      collabOwnerKey = null;
      for (const client of wss.clients) {
        try {
          client.terminate();
        } catch {
          // ignore
        }
      }
      await new Promise((resolve) => wss.close(() => resolve()));
    }
    if (httpServer) {
      const srv = httpServer;
      httpServer = null;
      listeningPort = null;
      startedAt = null;
      await new Promise((resolve) => {
        srv.close(() => resolve());
      });
    }
    return await getStatus();
  }

  async function setCollabMeta({ ownerKey, access } = {}) {
    if (typeof ownerKey === "string" && ownerKey.trim()) {
      collabOwnerKey = ownerKey.trim();
    } else if (ownerKey === null) {
      collabOwnerKey = null;
    }
    if (access === "edit" || access === "view") {
      collabAccess = access;
    }
    return await getStatus();
  }

  async function regeneratePairCode() {
    pairCode = generatePairCode();
    shareToken = generateToken();
    pairedTokens.clear();
    collabGuestToken = generateCollabToken();
    for (const peer of [...collabPeers.values()]) {
      if (!peer.member?.host) {
        try {
          peer.close(1008);
        } catch {
          // ignore
        }
      }
    }
    return await getStatus();
  }

  async function pairRemoteServer({
    serverUrl,
    pairCode: inputCode = "",
    token: inputToken = "",
    clientName = hostName,
    timeoutMs = 10000,
  } = {}) {
    const base = normaliseRemoteServerUrl(serverUrl);
    if (!base) {
      return { ok: false, code: "remoteServer.invalidUrl" };
    }
    try {
      const pairRes = await fetchImpl(`${base}${VOO_REMOTE_SERVER_API_PREFIX}/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pairCode: inputCode,
          token: inputToken,
          clientName,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await pairRes.json().catch(() => null);
      if (!pairRes.ok || !data?.ok || !data?.token) {
        return {
          ok: false,
          code:
            pairRes.status === 401
              ? "remoteServer.invalidPairCode"
              : "remoteServer.pairFailed",
          detail: data?.error || `HTTP ${pairRes.status}`,
        };
      }
      return {
        ok: true,
        url: base,
        token: data.token,
        engineEndpoint: buildRemoteEngineEndpoint(base),
        server: {
          name: data.server?.name || new URL(base).host,
          mode: data.server?.mode || null,
        },
      };
    } catch (error) {
      return {
        ok: false,
        code: "remoteServer.unreachable",
        detail: String(error?.message || error),
      };
    }
  }

  async function proxyRemoteRequest(request = {}) {
    const {
      url,
      method = "GET",
      json = null,
      headers = {},
      expect = "json",
      timeoutMs = 30000,
    } = request;

    if (!isRemoteServerApiUrl(url)) {
      return { ok: false, code: "remoteServer.urlNotAllowed", detail: { url } };
    }

    const reqHeaders = { ...headers };
    if (json && !reqHeaders["Content-Type"]) {
      reqHeaders["Content-Type"] = "application/json";
    }

    try {
      const response = await fetchImpl(url, {
        method,
        headers: Object.keys(reqHeaders).length > 0 ? reqHeaders : undefined,
        body: json ? JSON.stringify(json) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        return {
          ok: false,
          code:
            response.status === 401
              ? "localBackend.unauthorized"
              : "localBackend.httpError",
          detail: {
            url,
            status: response.status,
            body: await response.text().catch(() => ""),
          },
        };
      }
      if (expect === "bytes") {
        const buf = Buffer.from(await response.arrayBuffer());
        return { ok: true, base64: buf.toString("base64") };
      }
      return { ok: true, json: await response.json() };
    } catch (error) {
      return {
        ok: false,
        code: "localBackend.unreachable",
        detail: { url, cause: String(error) },
      };
    }
  }

  return {
    getStatus,
    detectTransports,
    start,
    stop,
    regeneratePairCode,
    setCollabMeta,
    pairRemoteServer,
    proxyRemoteRequest,
    dispose: stop,
  };
}

export function registerRemoteServerIpc(
  ipcMain,
  {
    app = {},
    getLocalEngineManager = () => null,
    isAuthorized = isAuthorizedSender,
    manager: injectedManager = null,
  } = {},
) {
  const manager =
    injectedManager ||
    createRemoteServerManager({
      app,
      getLocalEngineManager,
    });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.STATUS, async () => {
    return await manager.getStatus();
  });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.DETECT_TRANSPORTS, async () => {
    return { ok: true, transports: await manager.detectTransports() };
  });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.START, async (event, options = {}) => {
    if (!isAuthorized(event)) return { ok: false, code: "remoteServer.unauthorized" };
    try {
      return await manager.start(options);
    } catch (error) {
      return {
        ok: false,
        code: "remoteServer.startFailed",
        detail: String(error?.message || error),
      };
    }
  });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.STOP, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "remoteServer.unauthorized" };
    return await manager.stop();
  });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.REGENERATE_PAIR, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "remoteServer.unauthorized" };
    return await manager.regeneratePairCode();
  });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.SET_COLLAB_META, async (event, meta = {}) => {
    if (!isAuthorized(event)) return { ok: false, code: "remoteServer.unauthorized" };
    return await manager.setCollabMeta(meta);
  });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.PAIR, async (event, options = {}) => {
    if (!isAuthorized(event)) return { ok: false, code: "remoteServer.unauthorized" };
    return await manager.pairRemoteServer(options);
  });

  ipcMain.handle(VOO_REMOTE_SERVER_IPC_CHANNEL.REQUEST, async (event, request = {}) => {
    if (!isAuthorized(event)) return { ok: false, code: "remoteServer.unauthorized" };
    return await manager.proxyRemoteRequest(request);
  });

  return manager;
}
