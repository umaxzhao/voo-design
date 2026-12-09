# Windows acceptance: in-app MCP gateway

Run this after a Windows candidate build. The gateway is local-only by default; do not expose the port publicly.

## Acceptance bundle

Hashes and file list: `docs/windows-mcp-gateway-bundle/MANIFEST.json`.

- `tests/e2e/helpers/mcp_http_client.mjs`: real MCP client checks.
- `tests/e2e/mcp_gateway.e2e.mjs`: headless bridge, canvas, Settings UI and scope matrix.
- `tests/e2e/verify-mcp-audit-export.mjs`: audit export whitelist and privacy check.
- This document.
- Linux arm64 reference artifact: `VOO-Design-1.0.0-beta.16-linux-arm64.AppImage` (not a Windows installer; its hash is in the manifest).

Verify each bundle file on Windows and compare it with the manifest:

```powershell
Get-FileHash .\tests\e2e\verify-mcp-audit-export.mjs -Algorithm SHA256
```

For the Windows installer, record the artifact name and run:

```powershell
Get-FileHash .\VOO-Design-<version>-win-x64.exe -Algorithm SHA256
```

Do not substitute the Linux hash for the Windows installer hash.

## Shortest audit verification

1. In Settings → MCP click `Export audit`; the hint must say the file has no arguments, document text or token.
2. Run the verifier on the downloaded file:

```powershell
node tests/e2e/verify-mcp-audit-export.mjs .\voo-mcp-audit-<timestamp>.json
```

Expected: `MCP audit export verified: N entries, fields at,durationMs,errorCode,ok,scope,tool` and exit code 0. The verifier fails on any extra field, a token-like value, or a forbidden key such as `arguments`, `prompt`, `content` or `token`.

## Build and packaging

1. Build the Windows candidate: `npm run electron:build` followed by `npx electron-builder --win --dir` (or `npm run dist:all` for the full installer set). The Stringers brand index and its generator are tracked (`acfeca78`), so a clean checkout builds without copying untracked files.
2. Open `resources/app.asar` with `npx asar list` and confirm it contains:
   - `electron/mcp_gateway_manager.js`
   - `electron/mcp_server/stdio_server.js`
   - `electron/mcp_server/tool_catalog.js`
   - `scripts/mcp-http-server.mjs`
3. In the renderer bundle (`dist/assets/*.js`) confirm the settings page and the `mcpGateway` preload API are present (`VOO MCP gateway` text, `mcpGateway:status` channel).

## Settings

1. Launch the app and open Settings → MCP.
2. The VOO MCP gateway section shows the local address (`http://127.0.0.1:8787/mcp`), a masked token, `画布状态未知`, access `只读`, and no errors.
3. With the default read-only scope, a `create_shape` or `undo` call is rejected with a clear read-only error and the canvas does not change; `inspect_layer_tree` still works.
4. Enable `允许写操作`, confirm create/undo now work, then switch back to read-only and confirm they are rejected again.
5. Enable the gateway: status becomes running; `检查画布` reports connected when an editor project is open.
6. Show, copy, and regenerate the token. After regeneration, a client using the old token gets `401`, the new token works immediately without restarting the gateway, an in-flight call keeps running, and the scope is unchanged.
7. Change the port, confirm the URL follows it.
8. Confirm `netstat -ano | findstr :<port>` shows `LISTENING` on `127.0.0.1`, not `0.0.0.0`.
9. Make a few MCP calls: the audit lists tool name, read/write scope, success/error and duration, but no arguments, token or document text. Export the audit JSON and confirm it only has `at`, `tool`, `scope`, `ok`, `durationMs`, `errorCode` per entry (plus version/export metadata) and no token or arguments. Clear it, restart the app, and confirm it stays cleared; entries otherwise persist for up to 7 days with a 50-entry cap.

## Failure and restart

1. Occupy the configured port with another listener (for example a PowerShell `TcpListener`).
2. Disable and enable the gateway: the UI shows a visible error in `最近错误` (`EADDRINUSE`), the gateway is not running, and the setting stays enabled.
3. Change to a free port and enable: the gateway starts.
4. Quit and relaunch the app: enabled state, port, and token are restored (compare with `%APPDATA%/VOO Create/mcp-gateway.json`; the token is masked in the UI).
5. Inspect application logs and the state file: the bearer token must not appear in logs, error messages are redacted as `[redacted]`, and the state file is user-only.

## Real MCP canvas call

With an editor project open and the gateway enabled, run the checked-in client:

```powershell
node tests/e2e/helpers/mcp_http_client.mjs http://127.0.0.1:8787/mcp <bearer-token>
```

It also calls every tool from `tools/list` once in read-only mode: all 62 write tools (including `storyboard_edit` and `clip_edit`) must return the read-only error, the 17 read tools must not, and the canvas layer count must stay unchanged.

It performs:

```text
initialize
tools/list
tools/call inspect_layer_tree    -> baseline count
tools/call create_shape         {"kind":"rect","x":120,"y":90,"width":160,"height":100,"fill":"#ff3366","name":"MCP Acceptance Rect"}
tools/call inspect_layer_tree   -> count + 1, contains "MCP Acceptance Rect"
tools/call undo
tools/call inspect_layer_tree   -> baseline count again
```

Also check:

- Missing or wrong `Authorization: Bearer` returns `401`.
- Two concurrent read calls keep their request ids.
- An unknown tool returns an MCP error, and a following `ping` still succeeds.
- Closing the canvas makes the next tool call fail with a canvas-disconnected message; reopening the canvas and retrying succeeds.
- `DELETE /mcp` returns `200`.

Record the app version, Windows version, port, and the observed counts/errors in the release notes. Do not mark the check passed if the canvas was disconnected or the test was skipped.

## Windows audit run (2026-12-09)

Host `UMAX` (192.168.3.16), Node v24.22.3, connected through `/tmp/ubot-win/winrun.sh`.

### Script-level evidence (passed)

Synced and hash-verified:

- `tests/e2e/verify-mcp-audit-export.mjs`: `78DBFE356A63730543B66C689F8922B815366C35E421D5BD73620A4D0C91E2D8`
- Audit fixture `C:\tmp\voo-mcp-audit\win-audit-export.json`: `C58839DE35D2F3F5397DC83B87D4D9914EBB49063B54A50D620193E1180EADEE`. It was produced by the production `exportAudit()` from a real manager state, not hand-written.
- Bundle hashes: `docs/windows-mcp-gateway-bundle/MANIFEST.json`.

Positive result:

```text
MCP audit export verified: 3 entries, fields at,durationMs,errorCode,ok,scope,tool
EXIT=0
```

Manual scan of the same file: known token `False`, `arguments` `False`, `prompt` `False`, `content` `False`, `token` `False`.

Negative result (tampered copy with `arguments.secret` and a 48-hex token):

```text
MCP audit export rejected (5 problem(s)):
- entries[0] has unexpected fields: arguments,...,token,...
- Forbidden field at $.entries[0].arguments
- Forbidden field at $.entries[0].arguments.secret
- Forbidden field at $.entries[0].token
- Token-like value found in the export
EXIT=1
```

This is script-level evidence only; it is not an application UI pass.

### App UI environment

r7 ran the Windows Electron candidate and the gateway was observed in Settings as running, read/write and canvas connected (`docs/windows-storyboard-agent-acceptance.md`). The in-app audit `Export audit` click is not evidenced in the r7 report or artifacts, so it remains unverified; this record does not claim a Windows UI export pass.

### r7 follow-up for Skill III

r7 passed Qwen Storyboard on Windows. Remaining: click the in-app `Export audit` in the Windows app, verify the downloaded file with `verify-mcp-audit-export.mjs`, and record the Windows installer `Get-FileHash` SHA-256.
