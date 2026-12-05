/**
 * Unified Desktop Web Bridge & Local Editor Host.
 *
 * Runs alongside the VOO Local Engine daemon (auto-started by Tauri / Electron):
 *  1. WebSocket Extension Bridge on `127.0.0.1:17632` (`DESKTOP_LINK_PORT`) for
 *     signed-in Chrome ChatGPT / Gemini image generation & Pinterest relays.
 *  2. Local Editor HTTP Server on `127.0.0.1:17633` (`DESKTOP_EDITOR_PORT`) that
 *     serves the built editor (`dist/`), exposes web-image & Pinterest import APIs,
 *     and persists shared settings + project state on disk so the Desktop App and
 *     Chrome share one single set of projects and settings.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import ExtensionBridge from "./extension_bridge.js";
import { ensureChrome } from "./chrome-launcher.js";
import { createWebImageService } from "./web_image_service.js";
import {
  DESKTOP_EDITOR_PORT,
  DESKTOP_LINK_PORT,
  EVENTS,
} from "../src/shared/messages.js";
import {
  DEV_EXTENSION_ID,
  PUBLISHED_EXTENSION_ID,
} from "../src/shared/extension_id.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, "..", "dist");
const DEFAULT_SHARED_STATE_DIR = path.join(os.homedir(), ".voo-design", "shared-state");

const MIME_TYPES = {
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
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
};

function isAllowedCorsOrigin(origin) {
  if (!origin) return true;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return true;
  if (/^(tauri|https?):\/\/tauri\.localhost$/i.test(origin)) return true;
  if (origin === "tauri://localhost") return true;
  if (DEV_EXTENSION_ID && origin === `chrome-extension://${DEV_EXTENSION_ID}`) return true;
  if (PUBLISHED_EXTENSION_ID && origin === `chrome-extension://${PUBLISHED_EXTENSION_ID}`) return true;
  return false;
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin && isAllowedCorsOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req, maxBytes = 32 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error("payload_too_large");
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function readJsonFileSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonFileSafe(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

export function createDesktopWebBridge({
  host = "127.0.0.1",
  editorPort = DESKTOP_EDITOR_PORT,
  linkPort = DESKTOP_LINK_PORT,
  distDir = DEFAULT_DIST_DIR,
  sharedStateDir = DEFAULT_SHARED_STATE_DIR,
  bridge: injectedBridge = null,
  service: injectedService = null,
} = {}) {
  const relays = new Set();
  const sseClients = new Set();
  let pendingImport = null;
  let pendingImportTimer = null;

  const settingsFile = path.join(sharedStateDir, "settings.json");
  const projectsFile = path.join(sharedStateDir, "projects.json");

  function broadcastSse(eventName, payload) {
    const line = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(line);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function queueImportImage(payload) {
    if (!payload?.dataUrl) return;
    pendingImport = {
      dataUrl: payload.dataUrl,
      name: payload.name || "Pinterest Image",
      sourceUrl: payload.sourceUrl || "",
      timestamp: Date.now(),
    };
    clearTimeout(pendingImportTimer);
    pendingImportTimer = setTimeout(() => {
      pendingImport = null;
    }, 60_000);
    pendingImportTimer.unref?.();
    broadcastSse(EVENTS.IMPORT_IMAGE, pendingImport);
  }

  const link =
    injectedBridge ??
    new ExtensionBridge({
      port: linkPort,
      onRelay: (name, payload) => {
        for (const listener of relays) listener(name, payload);
        if (name === EVENTS.IMPORT_IMAGE) {
          queueImportImage(payload);
        }
      },
    });

  const imageService =
    injectedService ??
    createWebImageService({
      ensureChrome,
      bridge: link,
      subscribeRelay: (listener) => {
        relays.add(listener);
        return () => relays.delete(listener);
      },
      onProgress: (event) => {
        broadcastSse("webImage:progress", event);
      },
    });

  function serveStatic(req, res, pathname) {
    if (!fs.existsSync(distDir)) {
      sendJson(res, 503, { ok: false, error: "editor_dist_not_built" });
      return;
    }
    const safePath = pathname === "/" ? "/index.html" : pathname;
    const resolved = path.resolve(distDir, `.${safePath}`);
    if (!resolved.startsWith(distDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    let filePath = resolved;
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA fallback to index.html for client-side routes
      filePath = path.join(distDir, "index.html");
    }
    if (!fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
    });
    fs.createReadStream(filePath).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const urlObj = new URL(req.url || "/", `http://${host}:${editorPort}`);
    const pathname = urlObj.pathname;

    try {
      if (req.method === "GET" && pathname === "/api/desktop/health") {
        const addr = server.address();
        const port = typeof addr === "object" && addr ? addr.port : editorPort;
        sendJson(res, 200, {
          ok: true,
          app: "voo-design",
          appUrl: `http://${host}:${port}/`,
          linked: Boolean(link.linked),
          port,
          linkPort,
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/desktop/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ linked: Boolean(link.linked) })}\n\n`);
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/web-image/generate") {
        const body = await readJsonBody(req);
        const result = await imageService.generate(body ?? {});
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/web-image/cancel") {
        const body = await readJsonBody(req);
        const canceled = Boolean(imageService.cancel?.(body?.jobId));
        sendJson(res, 200, { ok: true, canceled });
        return;
      }

      if (req.method === "POST" && pathname === "/api/import-image") {
        const body = await readJsonBody(req);
        if (!body?.dataUrl) {
          sendJson(res, 400, { ok: false, error: "missing_data_url" });
          return;
        }
        queueImportImage(body);
        sendJson(res, 200, { ok: true, clients: sseClients.size });
        return;
      }

      if (req.method === "GET" && pathname === "/api/pending-import") {
        const item = pendingImport;
        pendingImport = null;
        clearTimeout(pendingImportTimer);
        sendJson(res, 200, { ok: true, item });
        return;
      }

      if (pathname === "/api/shared-state/settings") {
        if (req.method === "GET") {
          const data = readJsonFileSafe(settingsFile, { updatedAt: 0, entries: {} });
          sendJson(res, 200, { ok: true, ...data });
          return;
        }
        if (req.method === "PUT") {
          const body = await readJsonBody(req);
          const current = readJsonFileSafe(settingsFile, { updatedAt: 0, entries: {} });
          const nextEntries = { ...(current.entries || {}) };
          if (body?.entries && typeof body.entries === "object") {
            for (const [k, v] of Object.entries(body.entries)) {
              if (v === null) delete nextEntries[k];
              else if (typeof v === "string") nextEntries[k] = v;
            }
          }
          const next = { updatedAt: Date.now(), entries: nextEntries };
          writeJsonFileSafe(settingsFile, next);
          broadcastSse("sharedState:settings", { updatedAt: next.updatedAt, sourceId: body?.sourceId || null });
          sendJson(res, 200, { ok: true, updatedAt: next.updatedAt });
          return;
        }
      }

      if (pathname === "/api/shared-state/projects") {
        if (req.method === "GET") {
          const data = readJsonFileSafe(projectsFile, { updatedAt: 0, projects: [] });
          sendJson(res, 200, { ok: true, ...data });
          return;
        }
        if (req.method === "PUT") {
          const body = await readJsonBody(req);
          const next = {
            updatedAt: Date.now(),
            projects: Array.isArray(body?.projects) ? body.projects : [],
          };
          writeJsonFileSafe(projectsFile, next);
          broadcastSse("sharedState:projects", { updatedAt: next.updatedAt, sourceId: body?.sourceId || null });
          sendJson(res, 200, { ok: true, updatedAt: next.updatedAt });
          return;
        }
      }

      if (req.method === "GET" || req.method === "HEAD") {
        serveStatic(req, res, pathname);
        return;
      }

      sendJson(res, 404, { ok: false, error: "not_found" });
    } catch (error) {
      sendJson(res, 500, {
        ok: false,
        code: error?.code || "generic",
        error: error?.message || "internal_error",
      });
    }
  });

  let started = false;
  return {
    bridge: link,
    service: imageService,
    async start() {
      if (started) return this.info();
      if (!injectedBridge) link.start();
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(editorPort, host, () => {
          server.off("error", reject);
          resolve();
        });
      });
      started = true;
      return this.info();
    },
    info() {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : editorPort;
      return {
        host,
        port,
        appUrl: `http://${host}:${port}/`,
        linkPort,
        linked: Boolean(link.linked),
      };
    },
    async stop() {
      clearTimeout(pendingImportTimer);
      for (const res of sseClients) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      sseClients.clear();
      if (!injectedBridge) link.stop?.();
      if (!started) return;
      started = false;
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}
