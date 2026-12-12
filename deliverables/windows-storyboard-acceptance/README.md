# Windows Storyboard real-model acceptance package

Self-contained handoff for a Windows session. The macOS session that built it
has no provider and did not run PowerShell.

## Contents

```
accept-storyboard.ps1                  one-click wrapper
agent-storyboard-acceptance.mjs        MCP/model runner (no tool plan)
package-check.mjs                      manifest + required-file check
record-status.mjs                      fold a report into status.json
verify-acceptance-report.mjs           automatic pass/fail report check
status.json                            Windows execution state
protocol-test/protocol-check.mjs        fake-model protocol check (not real evidence)
protocol-test/agent_storyboard_acceptance.vitest.test.js
report.example.json                    redacted report shape
MANIFEST.sha256                        file hashes
HANDOFF.md                             Skill II handoff note
```

## Shortest run

Set the gateway and model variables, open a Storyboard, then:

```powershell
.\accept-storyboard.ps1 "把第二镜头缩短、加叠化和中文字幕并导出"
```

With a report and timeout:

```powershell
.\accept-storyboard.ps1 "把第二镜头缩短、加叠化和中文字幕并导出" `
  -ReportPath .\reports\storyboard-agent.json -TimeoutSec 600
```

Required variables:

```powershell
$env:VOO_MCP_HTTP_URL        = "http://127.0.0.1:8787/mcp"
$env:VOO_MCP_HTTP_TOKEN      = "<gateway token>"
$env:VOO_TEST_MODEL_BASE_URL = "http://<qwen-or-test-model>/v1"
$env:VOO_TEST_MODEL          = "<model id>"
$env:VOO_TEST_MODEL_API_KEY  = "<provider key>"
```

The wrapper checks this gateway, the model endpoint and **write** scope. Enable
write scope in Settings -> MCP before running.

## Protocol check (not real-model evidence)

```powershell
node .\protocol-test\protocol-check.mjs
```

It verifies JSON/`tool_calls`, multi-round error feedback, timeout, report output
and token/key redaction against fake local servers.

## Package and status

```powershell
# Hard gate: verifies the manifest, and the newest reports/*.json when present.
node .\package-check.mjs --allow-structural-only
```

For an r7 rerun, merge first so a blocked environment cannot erase prior model
evidence:

```powershell
node .\merge-acceptance-report.mjs .\reports\blocked-mcp-gateway.json .\reports\storyboard-agent.json
node .\package-check.mjs --report .\reports\storyboard-agent.json.merged.json --allow-structural-only
```

`package-check.mjs` writes `ACCEPTANCE.md` (short owner-readable summary) and
`status.json` with one of: `passed`, `blocked_environment`,
`model_did_not_select`, `tool_execution_failed`. It exits non-zero unless the
classification is `passed`. `blocked_environment` is not a model failure: the
summary shows any real-model evidence already recorded (for example, Qwen
autonomously choosing `storyboard_edit {op:read}` before the gateway was found
missing). Keep `reports\storyboard-agent.json` next to its `.mp4` and `.srt`.

Individual checks remain available:

```powershell
node .\verify-acceptance-report.mjs .\reports\storyboard-agent.json --allow-structural-only
node .\record-status.mjs .\reports\storyboard-agent.json
```

`package-check.mjs` verifies the manifest. `verify-acceptance-report.mjs` checks
the model choices, call order, MP4/SRT artifacts and secret redaction (drop
`--allow-structural-only` when ffprobe is installed). `record-status.mjs` writes the
model's chosen tools, call order, MP4/SRT artifact flags and pass/fail into
`status.json`.

## Hash verification

```powershell
Get-Content .\MANIFEST.sha256 | ForEach-Object {
  $hash, $file = $_ -split '  ', 2
  if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower() -ne $hash) {
    throw "Hash mismatch: $file"
  }
}
```

## Status

- r7 ran on Windows with the real Qwen model and passed: `read -> trim ->
  transition -> subtitle -> export`, MP4+SRT verified for the snapshot.
- `reports/r7/VERIFICATION.md` records the remaining gap: the later final
  report claims a different MP4 hash that is not present in this package.
- `pwsh` was not executed on the Mac; the wrapper is verified by Windows r7
  evidence, not by a Mac run.
