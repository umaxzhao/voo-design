# r7 Windows Storyboard real-model acceptance

Status: **PASSED** (real Qwen, in-app MCP gateway)

- Host: Windows 11 Pro 10.0.26100, PowerShell 5.1, Node v24.22.3 (`Umax`, 192.168.3.16).
- Main installed app: PID 21460 (`C:\Program Files\VOO Design\voo-design-tauri.exe`) was never closed or replaced.
- Candidate: `C:\Data\voo_r7` worktree of `origin/integration/editor-ui-fixes` at `8e20ac9c`, built as the Electron desktop app (Electron 43.8.0) into `C:\Data\voo_r7\release\win-unpacked`, then packaged as the unsigned NSIS installer `VOO-Design-1.0.0-beta.16-win-x64-setup.exe` (146,212,929 B, SHA-256 `7B7E5DF27CF55359CA91FBBCD98588E3AE7F552EF8F182BBA121D9325EA48DE2`).
- Isolated profile: `C:\Data\r7_profile` (`--user-data-dir=C:\Data\r7_profile\Chromium`), CDP on 9227, CLI bridge on 4180.
- Authoritative final report: `storyboard-agent.json` (13,735 B, SHA-256 `f54fbcf7…cdb5`), synced from `C:\Data\deliverables\windows-storyboard-acceptance\r7`. The `storyboard-agent.windows-final.*` copies are byte-identical.

## Gateway (Settings -> MCP & Skills, observed in the UI)

- 运行中 (running), 权限: 读写 (read/write), 画布已连接 (canvas connected).
- Local address `http://127.0.0.1:8787/mcp`, mask `bf63…663f`, port 8787, loopback only.

## Real model

- `qwen4-35b-a3b-iq4xs` served by the VOO local engine at `http://127.0.0.1:1234/v1`.
- No tool plan was supplied. The model received only `storyboard_edit`, `clip_edit`, `voo_status` and the brief
  「把第二镜头缩短、加叠化和中文字幕并导出」.

## Model's own choices (from `storyboard-agent.windows-final.json`)

```
storyboard_edit:read
storyboard_edit:trim        { index: 1, inPoint: 0, outPoint: 1.5 }
storyboard_edit:transition  { index: 1, type: dissolve, duration: 1 }
storyboard_edit:subtitle    { index: 1, subtitleIn: 0, subtitleOut: 1.5 }
storyboard_edit:caption     { index: 1, text: 这里是中文字幕 }
storyboard_edit:export
```

Result: `passed: true`; MP4 3.77 s / 113 frames, not partial; SRT has one Chinese cue.

## Artifacts

| File | Size | SHA-256 |
|---|---|---|
| `storyboard-agent.mp4` | 3,234,041 B | `0aa8c0ca68a20f89b5cd5a26ad6afc5cb94f8a497414e29bf8efbe675998a317` |
| `storyboard-agent.windows-final.srt` | 54 B | `a26f96338212f8cdb08180874731d4a8818f0f22b0fcf32838e7bb82243e0a5f` (1 cue, `这里是中文字幕`, 00:00:02,267 --> 00:00:03,767) |
| `storyboard-agent.windows-final.json` | 13,735 B | `f54fbcf7733ef5b8c22ce45e399a8c4b121c596ffb370ae4c431cf0fa11ccdb5` (full redacted report + transcript) |

The earlier snapshot (`storyboard-agent.json` 12,626 B, MP4 `7a933c31…475b`) is retained on disk for comparison.

`status.json` was folded with `record-status.mjs` -> `passed_windows`.

## Real defects fixed to get here

1. `package.json` `build.files` did not include `src/**/*.js`, so the packaged asar lacked `canvas_tools.js`
   and the MCP gateway IPC failed to register. Added the entry.
2. `renderStoryboardMp4` never returned the rendered movie while the export branch expected one; it now
   returns it. Export also read the stale `storyboard` state captured when the bridge effect was created;
   it now reads `storyboardRef.current`.
3. `accept-storyboard.ps1`: `$repoRoot` was the parent of a standalone package (now `$PSScriptRoot`);
   request timeout cap raised from 120 s to 600 s.
4. The acceptance runner forwarded the full base64 MP4 tool result back to the model; it is now replaced
   with an omission marker in the model message (the report keeps the artifact).
5. Electron `file://` origin was rejected by the loopback bridge (`Origin: file://`); allowed with
   `VOO_CLI_BRIDGE_ORIGINS=file://`, and the bridge was isolated on `VOO_CLI_BRIDGE_PORT=4180`.
6. The first `npm ci` was interrupted; several packages were incomplete (canvaskit-wasm, lucide-react,
   bluebird, the rollup native binary). They were repaired before building.

## Honest limits

- The Storyboard shot list was prepared by the harness (the text split call failed in this profile), and a
  page interval re-approved shots after model edits because edits reset approval and the model has no
  approve tool. The model's tool choices themselves were not supplied.
- The gateway was enabled through the same preload API the Settings buttons call; the Settings UI state
  was then verified in the UI.
- An unsigned NSIS installer was built and installed in isolation (`C:\Data\r7_install`). The installed
  copy passed gateway/canvas/MCP tool-call checks; the full model run was not repeated on it. See
  `INSTALL-ACCEPTANCE.md`.
