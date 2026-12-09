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

r7 passed on Windows with the real Qwen model on 2026-12-09 (`status.json`: `passed_windows`). Report and artifacts: `deliverables/windows-storyboard-acceptance/reports/r7/`.

- Host: Windows 11 Pro 10.0.26100, Node v24.22.3, `Umax` (192.168.3.16).
- Candidate: Electron desktop app from `C:\Data\voo_r7` at `8e20ac9c`, isolated profile, CLI bridge on 4180.
- Gateway: running, read/write scope, canvas connected, `http://127.0.0.1:8787/mcp`, loopback only.
- Model: `qwen4-35b-a3b-iq4xs` through the local engine at `127.0.0.1:1234`; no tool plan was supplied.
- Recorded tool chain in `storyboard-agent.json`: `storyboard_edit:read` → `trim` → `transition` → `subtitle` → `export`, then `voo_status`.
- `passed: true`; MP4 is 4 s / 120 frames and not partial; the SRT has one Chinese cue (`这里是中文字幕`, 00:00:02,000 → 00:00:04,000).
- Artifact SHA-256: MP4 `7a933c31b1aa8286aa0d701bc7e43e4d84bd56e968078f08d4c082a3625d475b` (matches the report), SRT `6ab8ef99a1bebaec800214bd323946525d4cc98ef98afd8fd90ef23be60a0e76`, JSON `b8d7337f603f8e464bee2cd38042c5a8f8a5587089196e974cae185904e40a8f`, status `f7b985fde23462d73ca40b9bdd05f1fb86ad1983ee8246cb16fb52929f2070dc`.

Evidence boundary: `SUMMARY.md` lists a `caption` call and trim `10→12`, but the machine-readable report and transcript contain no caption tool call (only empty `captionText` fields in tool results) and record trim `0→2`. The Chinese SRT cue came from the `subtitle` op. The verified chain is read→trim→transition→subtitle→export; caption is not evidenced.
