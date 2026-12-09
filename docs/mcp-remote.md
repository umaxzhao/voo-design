# Remote MCP gateway

`npm run mcp` starts the stdio MCP server used by local MCP clients. `npm run mcp:http` starts the same tool and resource catalog over Streamable HTTP so a remote MCP client (for example a provider connector) can reach the VOO canvas bridge.

## In-app settings

In the VOO desktop app, Settings → MCP → VOO MCP gateway controls the same server:

- Enable or disable the gateway, and see whether it is running.
- Read the local address (`http://127.0.0.1:<port>/mcp`), change the port, and check whether a canvas is connected.
- Show, copy, or regenerate the bearer token. Regenerating takes effect immediately without restarting the gateway: the old token gets `401`, the new token works, an in-flight call authenticated with the old token still completes, and the access scope does not change.
- Switch the access scope. The default is read-only: write tools (`create_shape`, `mutate_*`, `delete_layers`, `undo`, …) are rejected with a clear read-only error. Write access must be enabled explicitly and can be switched back to read-only without restarting the gateway.
- Review recent errors, including `EADDRINUSE` when the port is occupied.
- Review the recent-call audit: tool name, read/write scope, success/error and duration. It never stores the token, arguments or document text; it keeps at most 50 entries for 7 days across restarts and can be cleared. Export downloads a JSON file with only those fields (plus version, export time, limit and retention), which is useful for Windows acceptance and support.

The gateway binds `127.0.0.1` by default, the token and recent errors are stored in `mcp-gateway.json` with mode `0600`, and the token is never written to logs. An enabled gateway is restarted when the app starts again.

## Run it

```bash
VOO_MCP_HTTP_TOKEN=<long-random-token> npm run mcp:http
```

Options:

- `VOO_MCP_HTTP_PORT` (default `8787`)
- `VOO_MCP_HTTP_HOST` (default `127.0.0.1`)
- `VOO_MCP_HTTP_TOKEN` (required for remote use; a random token is printed when omitted)

Endpoint: `POST http://<host>:<port>/mcp`

```http
Authorization: Bearer <token>
Content-Type: application/json
```

The catalog is audited as a whole: a pinned catalog hash plus an explicit read-only set force every new tool through a scope review, and the headless acceptance calls all 79 tools once in read-only mode. The current audit is 17 read-only and 62 write tools; `storyboard_edit` and `clip_edit` are write tools and are rejected in read-only mode.

Tool definitions carry MCP annotations: `readOnlyHint` is true for inspection/export tools and false for write tools, with `destructiveHint` set accordingly. The gateway enforces the scope before forwarding `tools/call`, so a read-only token cannot mutate the canvas even if the client ignores the annotations.

The gateway speaks JSON-RPC 2.0: `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`. Requests are answered with `application/json`; notifications return `202`. Server-initiated SSE streams are not needed by the canvas tools and return `405` on `GET /mcp`. `DELETE /mcp` closes the session, missing or wrong bearer tokens return `401`, and the server binds `127.0.0.1` unless `VOO_MCP_HTTP_HOST` is set.

When a browser canvas is served from a custom dev origin, allow that origin on the bridge, for example `VOO_CLI_BRIDGE_ORIGINS=http://127.0.0.1:17633`.

## Acceptance

`node tests/e2e/mcp_gateway.e2e.mjs` starts the bridge, serves the editor, opens it in headless Chromium with Playwright and runs the acceptance client through the in-app manager. It warms Vite once, waits for a stable page, waits until the canvas has been connected for three consecutive checks, requires a read probe to answer, and runs the acceptance exactly once (no retry). It also drives the real Settings UI with the manager API injected in place of the preload: the rotation hint, masked token, Show/Copy/Hide, Regenerate (old token `401`, new token `200`, no gateway restart, scope unchanged) and reload persistence are asserted there. It passed locally on macOS with 11/11 checks and runs in the Ubuntu checks job of the release workflow.

The canvas link has a handshake timeout, a heartbeat that forces a reconnect when an open socket stops answering, a 1–30 second reconnect backoff and a reset on a successful open. The MCP server waits up to 8 seconds for a reconnecting canvas before returning `mcp.noCanvas`, so a brief page reload does not fail the first tool call. Unit regressions cover the handshake timeout, reconnect after a drop and concurrent calls with isolated errors (`tests/unit/canvas_mcp_link_resilience.test.js`, `tests/unit/mcp_reconnect_grace.test.js`).

On 2026-12-09 an HTTP MCP client ran against the in-app manager with a live canvas connected. Port 8787 was occupied, which the manager reported as `EADDRINUSE`; after changing to 8791 the first acceptance run hit a transient canvas reconnect (6 checks failed) and an immediate rerun passed all 11 checks: `initialize`, `tools/list`, `inspect_layer_tree` (empty canvas), `create_shape` (`MCP Acceptance Rect`), `inspect_layer_tree` (totalCount 1, contains the new layer), `undo`, and `inspect_layer_tree` (totalCount 0). The same checks had passed earlier against the standalone gateway: `initialize`, `tools/list`, `inspect_layer_tree` (empty canvas), `create_shape` (`MCP Acceptance Rect`), `inspect_layer_tree` (totalCount 1, contains the new layer), `undo`, and `inspect_layer_tree` (totalCount 0). Two concurrent read calls kept their request ids, an unknown tool returned an MCP error while a following `ping` succeeded, requests without or with a wrong bearer token returned `401`, and `DELETE /mcp` returned `200`. The gateway listed 79 canvas tools; `tools/list` alone is not evidence that the canvas can be operated, the create/undo round trip above is.

## Connect a provider

1. Start the VOO desktop app (or `npm run bridge`) so the canvas bridge and token are available.
2. Start the gateway and make it reachable from the provider: keep it on loopback and forward it with a tunnel, or set `VOO_MCP_HTTP_HOST=0.0.0.0` on a trusted network.
3. In the provider's MCP/connector settings add the URL and the bearer token.
4. Open the canvas in the VOO editor (`https://voo.run/editor/?mcp=1` or the desktop app).

Web ChatGPT and Gemini only expose MCP/connector support in some plans or clients; the VOO Chrome extension cannot register tools with the web model by itself. If a provider cannot add a remote MCP server, use a client that can run the stdio server instead (`npm run mcp`).

## Platform packaging

A macOS desktop candidate (`npm run dist:dir`) was built and its `app.asar` contains the gateway manager, the stdio MCP server, the tool catalog and `scripts/mcp-http-server.mjs`; the renderer bundle contains the settings page. The candidate cannot be launched on the build machine: macOS AMFI rejects its ad-hoc signature (`The file is adhoc signed or signed by an unknown certificate chain`), and no Developer ID identity was available. This is an environment blocker, not a pass; do not bypass Gatekeeper. Use the signed release build for live acceptance. Windows packaged acceptance is described in `docs/windows-mcp-gateway-acceptance.md`.

## Security

The gateway can mutate the canvas. Keep the token secret, prefer loopback plus a tunnel over exposing the port directly, and stop the process when finished.
