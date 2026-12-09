# Handoff to Skill II

This package is for the Windows session only. Do not run it on the macOS host:
that host has no provider and has already been marked as unable to produce
real-model evidence.

## When

Run after the current r6 work is closed.

## Steps

1. Copy this folder to the Windows machine with the Qwen or configured Test
   Model and the VOO MCP gateway.
2. Verify the hashes with the command in `README.md` and run
   `node .\package-check.mjs`.
3. Run the protocol check:
   `node .\protocol-test\protocol-check.mjs`
   This is not real-model evidence.
4. Open a Storyboard in the editor and enable write scope in Settings -> MCP.
5. Set the five environment variables listed in `README.md`.
6. Run:
   `.\accept-storyboard.ps1 "把第二镜头缩短、加叠化和中文字幕并导出" -ReportPath .\reports\storyboard-agent.json -TimeoutSec 600`
7. Verify and record in one step:
   `node .\package-check.mjs --allow-structural-only`
   This writes `ACCEPTANCE.md` and updates `status.json`; it exits non-zero if
   the report is missing or incomplete.
8. Return `reports\storyboard-agent.json`, the adjacent `.mp4`/`.srt`,
   `ACCEPTANCE.md`, `status.json` and the PowerShell output.

## Pass criteria

- The model itself chose `storyboard_edit` or `clip_edit`; no tool plan is
  supplied by the package.
- The recorded arguments match the brief (trim, dissolve, Chinese caption,
  export).
- The export completes.
- A prose-only reply or unrelated tool calls are a failure.

## Known limits

- The PowerShell wrapper was authored on macOS and has not been executed there
  (no `pwsh`).
- No real Qwen/Test Model run has happened yet.
- Never paste an unredacted token or API key into the report.
