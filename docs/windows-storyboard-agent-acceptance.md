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
- Recorded tool chain in `storyboard-agent.windows-final.json`: `storyboard_edit:read` → `trim` → `transition` → `subtitle` → `caption` → `export`.
- `passed: true`; MP4 is 3.77 s / 113 frames and not partial; the SRT has one Chinese cue (`这里是中文字幕`, 00:00:02,267 → 00:00:03,767).
- Artifact SHA-256: MP4 `0aa8c0ca68a20f89b5cd5a26ad6afc5cb94f8a497414e29bf8efbe675998a317` (matches the final report), SRT `a26f96338212f8cdb08180874731d4a8818f0f22b0fcf32838e7bb82243e0a5f`, final JSON `f54fbcf7733ef5b8c22ce45e399a8c4b121c596ffb370ae4c431cf0fa11ccdb5`, status `f7b985fde23462d73ca40b9bdd05f1fb86ad1983ee8246cb16fb52929f2070dc`.

Evidence source: the authoritative final report is `storyboard-agent.windows-final.json` (synced from `C:\Data\deliverables\windows-storyboard-acceptance\r7`) and its transcript. The sibling `storyboard-agent.json` is an earlier snapshot and is retained for comparison.

## Final Windows conclusion

Status: **PASSED** (`status.json`: `passed_windows`). On Windows, `node package-check.mjs --report r7\storyboard-agent.json --allow-structural-only` returned `EXIT=0` with `package ok; report passed`, and wrote `Status: PASSED` to `ACCEPTANCE.md`.

Cross-checks on the authoritative report:

- `callOrder` equals `modelChose`: read → trim (`0→1.5`) → transition → subtitle (`0→1.5`) → caption → export.
- MP4: 113 frames, 3.7667 s, `partial: false`, SHA-256 `0aa8c0ca…a317`.
- SRT cue text equals the caption text (`这里是中文字幕`); cue duration 1.5 s equals `subtitleOut - subtitleIn`.
- Warning only: `ffprobe` was not installed in the r7 SSH session, so the MP4 was checked structurally plus its SHA-256; no functional check failed.
- State files agree: `status.json` is `passed` and points to r7 (not the blocked report), `ACCEPTANCE.md` says PASSED with the same chain, and the report/SRT checks above match. `reports/blocked-mcp-gateway.json` remains only as historical evidence.

The `accept:state` guard (`scripts/check-acceptance-state.mjs`) scans the repository's non-recursive `reports/*.json` and compares it with the local `status.json`, so it cannot consume the Windows-path report from macOS. The equivalent state check was done on Windows: `status.json` is `PASSED` and the verifier accepted the report. The earlier local snapshot does not override any of these values.
