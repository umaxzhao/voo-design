# Storyboard real-model acceptance

Status: **BLOCKED_ENVIRONMENT**
Checked: 2026-12-09T08:27:49.906Z
Report: `/Volumes/TD/Projects/voo_design/deliverables/windows-storyboard-acceptance/reports/blocked-mcp-gateway.json`
Model: qwen4-35b-a3b-iq4xs
Real model evidence: The model autonomously returned tool_calls: storyboard_edit {"op":"read"} (finish_reason tool_calls, HTTP 200).
Model chose: nothing
Call order: empty
MP4: missing
SRT: `missing` (0 cues)

Failures:
- blocked: the environment did not provide the MCP gateway, so no tool could execute
- blocked: no export could run without the gateway
- callOrder is empty
- callOrder does not end with export
- artifacts.mp4Path is missing on disk
- artifacts.srt is empty
