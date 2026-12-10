# MCP gateway desktop bridge

The MCP HTTP gateway is a Node server. Each desktop shell exposes it to the Settings UI through its own IPC surface.

## Desktop mainline: Tauri

The desktop mainline is the Tauri 2 shell under `src-tauri/`. The Electron candidate and its r7 Storyboard evidence are historical records; they do not decide the current desktop architecture.

Tauri implementation:

| Path | Role |
| --- | --- |
| `scripts/tauri-mcp-gateway.mjs` | Node sidecar speaking JSON lines (`status`, `setEnabled`, `setPort`, `setScope`, `rotateToken`, `clearAudit`, `exportAudit`, `checkCanvas`) and wrapping `createMcpGatewayManager`. |
| `src-tauri/src/main.rs` | `ManagedGateway` owns the sidecar; `mcp_gateway_request` relays one command; the sidecar starts at app setup and is killed on exit. |
| `scripts/build-tauri-cli-bridge.mjs` | Bundles the sidecar (with the gateway and manager) into `src-tauri/resources/mcp/tauri-mcp-gateway.mjs`. |
| `src-tauri/tauri.conf.json` | Ships `resources/mcp/` as the app resource directory. |
| `src/shared/tauri_desktop_bridge.js` | Maps `vooDesktop.mcpGateway.*` to the `mcp_gateway_request` Tauri command. |
| `src/canvas/components/agent_mcp_settings.jsx` | The same Settings → MCP UI for both shells. |
| `tests/unit/tauri_mcp_gateway_sidecar.test.ts` | Sidecar protocol, default read-only scope, token rotation and `0600` persistence. |

State lives in `app_data_dir/mcp-gateway.json`. The gateway binds `127.0.0.1` by default. The bearer token is returned through authorized IPC and is never logged.

Build path (tauri-cli is not a repository dependency):

```bash
cargo install tauri-cli --version "^2"
cd src-tauri
cargo tauri build
```

Windows installers come from the Tauri bundle targets in `tauri.conf.json`. There is currently no Tauri release workflow in this repository; adding one is required before the Windows Tauri acceptance can run in CI.

Local verification: `node scripts/build-tauri-cli-bridge.mjs` succeeds, the sidecar test passes, and `cargo check` passes on macOS. Running the Tauri app on Windows remains an open acceptance item.

## Historical Electron paths

These are kept for the recorded Electron r7 evidence only:

- `electron/mcp_gateway_manager.js`: manager and IPC registration.
- `electron/main.cjs`: `registerMcpGatewayIpc(ipcMain, { app })`.
- `electron/preload.cjs`: `vooDesktop.mcpGateway`.
- `package.json`: `mcp:http` script and `build.files`.

Do not copy `electron/preload.cjs` or `electron/main.cjs` into Tauri; the Tauri shim maps methods to Rust commands instead.

## Windows shell performance notes

Observed on the Windows host `UMAX` on 2026-12-09: WebView2 runtime `157.0.4341.60`, NVIDIA RTX 3090 driver `32.0.16.1088`, no `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` (hardware acceleration is not disabled by flags), installed app `1.0.0-beta.16`, 31 WebView2 processes using about 1.25 GB working set. These are environment facts, not a latency profile.

Measured on the same code: a tool call while the canvas is disconnected takes **8068 ms** to return its error (the 8 s reconnect grace plus polling). Tauri synchronous commands run on the IPC path, so `mcp_gateway_request` is now `async` and its blocking relay runs in `spawn_blocking`; file read/write commands use `spawn_blocking` too. Per-command Windows latency profiling (WebView2 tracing) is still pending.
