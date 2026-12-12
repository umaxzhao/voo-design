# Handoff: Windows Tauri shell performance before/after

The shell fix is in `src-tauri/src/main.rs` (commit `3d41e857`):

- `mcp_gateway_request` is `async` and runs its blocking sidecar relay in `tauri::async_runtime::spawn_blocking`.
- `read_file_text`, `write_file_text`, `read_file_bytes` and `write_file_bytes` also use `spawn_blocking`.

Measured on the shared code before the fix: a tool call with the canvas disconnected returned its error after **8068 ms**. The call latency stays about the same; the fix is that it no longer occupies the Tauri IPC/main thread.

This machine cannot run the Windows candidate, so the before/after UI measurement is handed to Skill III. Nothing here is a claimed pass.

## Exact source

- `src-tauri/src/main.rs`: gateway relay and file IO commands.
- `scripts/tauri-mcp-gateway.mjs`: sidecar wrapping the MCP gateway manager.
- `src/shared/tauri_desktop_bridge.js`: `vooDesktop.mcpGateway.*` to `mcp_gateway_request`.
- `scripts/build-tauri-cli-bridge.mjs`: bundles the sidecar into `src-tauri/resources/mcp/tauri-mcp-gateway.mjs`.
- `src/canvas/components/agent_mcp_settings.jsx`: Settings → MCP UI (shared with Electron).
- `tests/unit/tauri_mcp_gateway_sidecar.test.js`: sidecar protocol and persistence.
- `tests/unit/desktop_mcp_bridge_parity.test.js`: Electron/Tauri method parity.

## Isolated tool install (no global changes)

`@tauri-apps/cli` is not in this repository's `package.json` or lockfile, so install it in a separate directory:

```powershell
mkdir C:\Data\voo_tauri_tools -Force
cd C:\Data\voo_tauri_tools
npm init -y
npm install @tauri-apps/cli@^2
```

## Candidate build (do not replace the installed app)

1. Sync a checkout of the current source to `C:\Data\voo_perf` (exclude `node_modules`, include the prebuilt `dist/` and `src-tauri/resources/mcp/`).
2. Build with the isolated CLI and no installer bundle:

```powershell
cd C:\Data\voo_perf
C:\Data\voo_tauri_tools\node_modules\.bin\tauri.cmd build --no-bundle
```

The binary is `src-tauri\target\release\voo-design-tauri.exe`. Use a separate `WEBVIEW2_USER_DATA_FOLDER` and do not touch `C:\Program Files\VOO Design`.

## Startup finding

A no-bundle candidate that keeps the installed app's identifier exits silently while the installed app is running. For isolated runs build the candidate with a separate identifier (for example `run.voo.design.tauri.perf` in a `--config` override). With that override the candidate stays alive.

In this build, WebView2 remote debugging was not exposed by either `app.windows[].additionalBrowserArgs` or `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` (no listener on the chosen port), so IPC could not be driven from outside. Use a Windows GUI agent or add a first-class debug configuration before repeating the measurement.

## Measurement

1. Start the candidate with WebView2 remote debugging:

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9229"
$env:WEBVIEW2_USER_DATA_FOLDER = "C:\Data\voo_perf_webview"
C:\Data\voo_perf\src-tauri\target\release\voo-design-tauri.exe
```

2. Forward the port from the macOS/controller side: `ssh -L 9229:127.0.0.1:9229 root@192.168.3.16`.
3. Connect with Playwright `chromium.connectOverCDP("http://127.0.0.1:9229")`.
4. In the page, measure event-loop lag with a 16 ms interval while triggering each case:
   - MCP call with the canvas disconnected (gateway enabled, editor closed).
   - Small file write/read and a large (for example 100 MB) file write/read through `vooDesktop`.
   - AI streaming with the local Qwen model, if available.
5. Record `maxLagMs` and the call duration for each case, before (parent commit) and after (`3d41e857`).
6. Check sidecar cleanup: quit the candidate, confirm no `node` child running `tauri-mcp-gateway.mjs` remains, and confirm the next launch restores settings.
7. Check error recovery: send an unknown op through `mcpGateway` and confirm the Settings status still works afterwards.

## Result file for Skill III

Write `C:\Data\deliverables\windows-tauri-shell-perf\r7-perf.json`:

```json
{
  "commit": "3d41e857",
  "webview2": "157.0.4341.60",
  "gpu": "NVIDIA RTX 3090 32.0.16.1088",
  "before": { "mcpDisconnected": { "callMs": null, "maxLagMs": null } },
  "after": { "mcpDisconnected": { "callMs": null, "maxLagMs": null } },
  "fileIo": { "smallMs": null, "largeMs": null, "maxLagMs": null },
  "streaming": { "maxLagMs": null, "note": "" },
  "sidecarExit": { "exited": null },
  "errorRecovery": { "ok": null },
  "notes": "Fill only with measured values; do not copy this template."
}
```

Do not mark a case passed without a measured value. The call latency can stay near 8 s in both builds; the acceptance signal is the event-loop `maxLagMs` staying small after the fix.
