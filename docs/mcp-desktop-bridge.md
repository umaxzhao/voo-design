# MCP gateway desktop bridge

The MCP HTTP gateway is a Node server. The desktop shell exposes it to the Settings UI through its own IPC surface.

## Current release architecture: Electron

`.github/workflows/release.yml` builds the desktop installers with electron-builder for Windows, macOS and Linux, so the r7 Windows candidate is the Electron app.

Exact source paths:

| Path | Role |
| --- | --- |
| `electron/mcp_gateway_manager.js` | Gateway lifecycle, persistence, token rotation, scope, sanitized audit, IPC registration. |
| `electron/main.cjs` | Registers the manager (`registerMcpGatewayIpc(ipcMain, { app })`) and disposes it on quit. |
| `electron/preload.cjs` | Exposes `vooDesktop.mcpGateway`: `status`, `setEnabled`, `setPort`, `rotateToken`, `setScope`, `clearAudit`, `exportAudit`, `checkCanvas`. |
| `src/canvas/components/agent_mcp_settings.jsx` | Settings → MCP section (enable, address, port, token, scope, canvas check, audit list/export/clear, errors, guides). |
| `src/shared/i18n/zh.js`, `src/shared/i18n/en.js` | Settings copy. |
| `scripts/mcp-http-server.mjs` | Streamable HTTP MCP transport and per-request token/scope enforcement. |
| `electron/mcp_server/stdio_server.js` | JSON-RPC tools/resources and the canvas reconnect grace. |
| `electron/mcp_server/tool_catalog.js` | Tool catalog and `readOnlyHint`/`destructiveHint` annotations. |
| `package.json` | `mcp:http` script and the `scripts/mcp-http-server.mjs` entry in `build.files`. |
| `tests/unit/mcp_gateway_manager.test.js`, `tests/unit/mcp_http_server.test.js`, `tests/unit/mcp_scope_catalog.test.js`, `tests/e2e/mcp_gateway.e2e.mjs` | Manager, transport, scope and real-client coverage. |

Build notes:

- `npm run dist` / `dist:dir` package `electron/**/*` and every path listed in `build.files`. If the gateway script moves, update that list or it will be missing from `app.asar`.
- The preload is shipped as `electron/preload.cjs`; new APIs must be added there, not invented in the renderer.
- The Settings page is bundled into `dist/` by Vite.
- Gateway state (including the token and the sanitized audit) lives in `mcp-gateway.json` under `app.getPath("userData")`, mode `0600`.
- The gateway binds `127.0.0.1` by default. Do not expose the port publicly.

The browser UI e2e injects a preload-shaped shim because a plain browser has no `vooDesktop`. The packaged Electron preload path is checked on Windows as part of r7.

## Tauri differences

The repository also has a Tauri shell (`src-tauri/tauri.conf.json`), but it is not the Windows release candidate.

- In Tauri, `window.vooDesktop` is installed by `src/shared/tauri_desktop_bridge.js`, which maps each method to `window.__TAURI_INTERNALS__.invoke(<rust command>)`.
- Rust commands live in `src-tauri/src/main.rs` and are registered in `tauri::generate_handler!`.
- `electron/preload.cjs` and `electron/main.cjs` are not used by Tauri. Copying them into a Tauri build does nothing.
- The gateway is a Node HTTP server. A Tauri bridge would either spawn `scripts/mcp-http-server.mjs` as a Node sidecar (the same pattern as the local engine script) or reimplement the manager in Rust.
- Minimal Tauri command surface for parity: `mcp_gateway_status`, `mcp_gateway_set_enabled`, `mcp_gateway_set_port`, `mcp_gateway_set_scope`, `mcp_gateway_rotate_token`, `mcp_gateway_clear_audit`, `mcp_gateway_export_audit`, `mcp_gateway_check_canvas`, mapped to the same `mcpGateway` object in `tauri_desktop_bridge.js`.
- This Tauri bridge is not implemented because the Windows candidate is Electron. Implement it in Rust plus the shim if Tauri becomes the candidate; do not copy Electron files.

## r7 checklist for Skill III

1. Confirm the candidate is the Electron build from `release.yml` (`win x64`).
2. In `app.asar`, confirm `electron/mcp_gateway_manager.js`, `electron/preload.cjs` and `scripts/mcp-http-server.mjs` are present.
3. Open Settings → MCP: enable the gateway, check the address, switch scope read-only → read/write, rotate the token (old `401`, new `200`, no restart), and export the audit.
4. Run `node tests/e2e/verify-mcp-audit-export.mjs <exported.json>` and the real-canvas MCP checks from `docs/windows-mcp-gateway-acceptance.md`.
5. Record the Windows installer SHA-256.
