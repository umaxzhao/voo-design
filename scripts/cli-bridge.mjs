/**
 * `npm run bridge` — starts the local CLI bridge so the web editor can use the
 * local CLI agents installed on this machine.
 *
 *   VOO_CLI_BRIDGE_PORT     port to bind (default 4179; the page dials it)
 *   VOO_CLI_BRIDGE_ORIGINS  extra allowed page origins, comma-separated
 *
 * With `--tauri-pipe` (and VOO_CLI_BRIDGE_PARENT_PID set) the Tauri host owns
 * this process and talks over its anonymous stdin/stdout instead: no listener,
 * no token file, no page origin.
 */

import {
  DEFAULT_CLI_BRIDGE_ORIGINS,
  startCliBridgeServer,
} from "../electron/cli_bridge_server.js";
import { createWsIpcAdapter } from "../electron/ws_ipc_adapter.js";
import { checkCliStatus, registerLocalCliIpc } from "../electron/local_backend_bridge.js";
import { attachTauriCliPipe } from "../electron/tauri_cli_pipe.js";
import { CLI_BRIDGE_DEFAULT_PORT } from "../src/shared/cli_bridge_protocol.js";
import { tokenFilePath } from "../src/shared/cli_bridge_token.js";

const pipeMode = process.argv[2] === "--tauri-pipe" && Boolean(process.env.VOO_CLI_BRIDGE_PARENT_PID);
let bridge = null;
let dispose = null;

if (pipeMode) {
  const adapter = createWsIpcAdapter();
  const registration = registerLocalCliIpc(adapter.ipcMain, { isAuthorized: () => true });
  dispose = () => registration?.dispose?.();
  attachTauriCliPipe({ adapter, input: process.stdin, output: process.stdout, checkStatus: checkCliStatus });
} else {
  const rawPort = process.env.VOO_CLI_BRIDGE_PORT;
  const port = rawPort ? Number(rawPort) : CLI_BRIDGE_DEFAULT_PORT;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid VOO_CLI_BRIDGE_PORT: ${rawPort}`);
  }
  const extraOrigins = (process.env.VOO_CLI_BRIDGE_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  bridge = await startCliBridgeServer({
    port,
    origins: [...DEFAULT_CLI_BRIDGE_ORIGINS, ...extraOrigins],
  });
  process.stdout.write(
    `VOO CLI bridge listening on ws://127.0.0.1:${bridge.port}\n` +
    `CLI bridge token file: ${tokenFilePath()}\n`,
  );
}

// close() also releases the Codex child process, MCP server and temp dir.
const shutdown = () => {
  Promise.resolve(bridge ? bridge.close() : dispose?.()).then(
    () => process.exit(0),
    (error) => {
      process.stderr.write(`CLI bridge shutdown failed: ${error?.message ?? error}\n`);
      process.exit(1);
    },
  );
};
if (pipeMode) {
  // The Tauri host closed the pipe: there is nothing left to serve.
  process.stdin.once("end", shutdown);
  process.stdin.once("close", shutdown);
}
// Tauri owns this server without keeping Node attached to a terminal.
const parentPid = Number(process.env.VOO_CLI_BRIDGE_PARENT_PID);
if (Number.isSafeInteger(parentPid) && parentPid > 0) {
  const monitor = setInterval(() => {
    try { process.kill(parentPid, 0); }
    catch (error) {
      if (error.code === "ESRCH") {
        clearInterval(monitor);
        shutdown();
      }
    }
  }, 1000);
  monitor.unref();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
