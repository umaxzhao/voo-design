#!/usr/bin/env node
/**
 * Standalone CLI entrypoint for the unified VOO Local Engine daemon.
 *
 * Usage:
 *   node scripts/voo-local-engine.mjs [--port 1234] [--models-dir /Volumes/TD/models]
 */

import { createLocalEngineServer } from "../electron/local_engine_server.js";
import { createDesktopWebBridge } from "../electron/desktop_web_bridge.js";
import {
  VOO_LOCAL_ENGINE_DEFAULT_HOST,
  VOO_LOCAL_ENGINE_DEFAULT_PORT,
} from "../src/shared/local_engine_contract.js";

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port" && argv[i + 1]) {
      opts.port = Number(argv[++i]);
    } else if (arg === "--host" && argv[i + 1]) {
      opts.host = argv[++i];
    } else if (arg === "--models-dir" && argv[i + 1]) {
      opts.modelsRoot = argv[++i];
    } else if (arg === "--state-dir" && argv[i + 1]) {
      opts.stateDir = argv[++i];
    } else if (arg === "--require-pair-code") {
      opts.requirePairCode = true;
    }
  }
  return opts;
}

const cli = parseArgs(process.argv.slice(2));
const server = createLocalEngineServer({
  host: cli.host || process.env.VOO_LOCAL_ENGINE_HOST || VOO_LOCAL_ENGINE_DEFAULT_HOST,
  port:
    Number.isInteger(cli.port) && cli.port >= 0
      ? cli.port
      : Number(process.env.VOO_LOCAL_ENGINE_PORT ?? VOO_LOCAL_ENGINE_DEFAULT_PORT),
  modelsRoot: cli.modelsRoot || process.env.VOO_LOCAL_ENGINE_MODELS_DIR || "",
  stateDir: cli.stateDir || process.env.VOO_LOCAL_ENGINE_STATE_DIR || undefined,
  requirePairCode: Boolean(cli.requirePairCode || process.env.VOO_LOCAL_ENGINE_REQUIRE_PAIR_CODE === "1"),
});

async function main() {
  const info = await server.start();
  let webBridge = null;
  let webBridgeInfo = null;
  if (process.env.VOO_DISABLE_DESKTOP_BRIDGE !== "1") {
    try {
      webBridge = createDesktopWebBridge();
      webBridgeInfo = await webBridge.start();
    } catch (err) {
      console.warn("[voo-local-engine] Desktop web bridge failed to start:", err?.message || err);
    }
  }
  console.info(
    JSON.stringify({
      event: "voo_local_engine_started",
      endpoint: info.endpoint,
      modelsRoot: info.modelsRoot,
      desktopAppUrl: webBridgeInfo?.appUrl ?? null,
      extensionLinkPort: webBridgeInfo?.linkPort ?? null,
      pid: process.pid,
    }),
  );

  const shutdown = async () => {
    if (webBridge) {
      await webBridge.stop().catch(() => {});
    }
    await server.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[voo-local-engine] Failed to start:", err);
  process.exit(1);
});
