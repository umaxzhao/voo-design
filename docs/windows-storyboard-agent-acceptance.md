# Windows real-model Storyboard acceptance

Run this on the Windows machine that has the Qwen or configured Test Model and
the VOO MCP gateway. The macOS session that authored it has no provider and
cannot produce a real-model pass.

## One-click run

Open a PowerShell window in the repository root:

```powershell
$env:VOO_MCP_HTTP_URL       = "http://127.0.0.1:8787/mcp"
$env:VOO_MCP_HTTP_TOKEN     = "<Settings -> MCP access token>"
$env:VOO_TEST_MODEL_BASE_URL = "http://<qwen-or-test-model>/v1"
$env:VOO_TEST_MODEL          = "<model id>"
$env:VOO_TEST_MODEL_API_KEY  = "<provider key>"

.\scripts\accept-storyboard.ps1 "把第二镜头缩短、加叠化和中文字幕并导出" `
  -ReportPath .\reports\storyboard-agent.json `
  -TimeoutSec 600
```

Optional switches:

- `-MaxRounds 8`: maximum model/tool rounds.
- `-SkipScopePreflight`: skip the read-only check (not recommended).
- `-TimeoutSec 600`: total and per-request timeout budget.
- `-ReportPath .\reports\storyboard-agent.json`: write the JSON report.

## What the wrapper checks

1. `node` is available.
2. Gateway URL/token, model base URL, model id and API key are present.
3. The MCP gateway answers and is in **write** scope. In read-only scope it
   stops and tells the operator to enable write access in Settings -> MCP.
4. A Storyboard panel is open.
5. The model is given the live `tools/list` catalog and the natural-language
   brief. No tool plan is written by the script.
6. The model chooses tools; each call goes through the HTTP MCP gateway.
7. Tool errors are sent back to the model for the next round.

## Report format

```json
{
  "model": "qwen-test",
  "instruction": "把第二镜头缩短、加叠化和中文字幕并导出",
  "toolsOffered": ["storyboard_edit", "clip_edit", "voo_status"],
  "modelChose": [
    { "name": "storyboard_edit", "args": { "op": "trim", "index": 1, "outPoint": 0.4 } },
    { "name": "clip_edit", "args": { "op": "transition", "index": 1, "type": "dissolve", "duration": 0.2 } }
  ],
  "passed": true,
  "reason": "The model edited and exported the Storyboard.",
  "transcript": [
    { "type": "tool_call", "name": "storyboard_edit", "args": { "op": "read" } },
    { "type": "tool_result", "name": "storyboard_edit", "isError": false, "text": "..." }
  ]
}
```

Pass criteria:

- The model itself selected `storyboard_edit` or `clip_edit`.
- The recorded arguments satisfy the brief.
- The final export succeeded.
- A model that only writes prose or calls unrelated tools is a failure.

## Redaction

The Node runner redacts the MCP token, the model API key and any
`Authorization: Bearer ...` value from the report and transcript. The
PowerShell wrapper never prints the environment values. Never paste a report
that contains an unredacted secret.

## Current evidence

No real Windows model run has been recorded yet. The latest implementation
deployment is at https://voo.run/editor/.
