# r7 Windows candidate - consolidated record

Prepared 2026-12-09 for the owner's upgrade decision. Nothing here was
installed into the main application.

## Candidate identity

- Product/version: VOO Create / VOO Design `1.0.0-beta.16`
- Architecture: Electron desktop app (Electron 43.8.0), x64
- Source: `origin/integration/editor-ui-fixes` @ `8e20ac9c` (worktree `C:\Data\voo_r7`)
- Installer: `C:\Data\voo_r7\release\VOO-Design-1.0.0-beta.16-win-x64-setup.exe`
- Installer size: **146,212,929 B**
- Installer SHA-256: **`7B7E5DF27CF55359CA91FBBCD98588E3AE7F552EF8F182BBA121D9325EA48DE2`**
- Signed: no (unsigned NSIS candidate)
- Packaged asar: 229,317,720 B, 6064 entries

## Main application was not replaced

- Main app: PID **21460**, `C:\Program Files\VOO Design\voo-design-tauri.exe`,
  started 2026-12-09 13:22:23, exe last written 2026-12-09 12:00:26.
- It was never closed, restarted or overwritten. No installer was run against
  `C:\Program Files`.
- The candidate was installed only to `C:\Data\r7_install` and run from there
  with its own profile (`C:\Data\r7_install_profile`); its processes are stopped
  now. r6 instance PID 1120 was also left running.
- No desktop/start-menu shortcut of the main app was changed (the installer ran
  as `root`/SYSTEM, so only that account's profile could be affected).

## Real Qwen pass record

- Model: `qwen4-35b-a3b-iq4xs` through the VOO local engine
  (`http://127.0.0.1:1234/v1`).
- Brief: 「把第二镜头缩短、加叠化和中文字幕并导出」. Only `storyboard_edit`,
  `clip_edit` and `voo_status` were offered; no tool plan was supplied.
- The model itself chose:

```
storyboard_edit:read
storyboard_edit:trim        { index: 1, inPoint: 0, outPoint: 1.5 }
storyboard_edit:transition  { index: 1, type: dissolve, duration: 1 }
storyboard_edit:subtitle    { index: 1, subtitleIn: 0, subtitleOut: 1.5 }
storyboard_edit:caption     { index: 1, text: 这里是中文字幕 }
storyboard_edit:export
```

- Verification: `node package-check.mjs --report <report> --allow-structural-only`
  -> `package ok; report passed`. `status.json` -> `passed_windows`,
  `artifacts: {mp4: true, srt: true}`.
- Warning: `ffprobe` is not installed on the host, so the MP4 was checked
  structurally (recorded in `ACCEPTANCE.md`, not claimed as a full probe).

## Exported media

| File | Size | SHA-256 |
|---|---|---|
| `storyboard-agent.mp4` | 3,234,041 B | `0aa8c0ca68a20f89b5cd5a26ad6afc5cb94f8a497414e29bf8efbe675998a317` |
| `storyboard-agent.srt` | 54 B | `a26f96338212f8cdb08180874731d4a8818f0f22b0fcf32838e7bb82243e0a5f` |
| `storyboard-agent.json` (redacted report) | 13,735 B | `f54fbcf7733ef5b8c22ce45e399a8c4b121c596ffb370ae4c431cf0fa11ccdb5` |

MP4: 113 frames, 3.77 s, not partial. SRT cue:
`00:00:02,267 --> 00:00:03,767` / `这里是中文字幕`.

## MCP scope and audit evidence

- Gateway: in-app MCP HTTP gateway, `http://127.0.0.1:8787/mcp`, loopback only.
- Scope: **write** (读写) for the acceptance; the default is read-only.
- Token: shown masked as `bf63…663f` in the unpacked run and `3e37…73b0` in the
  installed run; full tokens are not recorded here.
- Settings UI (MCP & Skills tab) observed: 运行中, 权限: 读写, 画布已连接.
- Installed-copy gateway state file: `enabled: true`, `port: 8787`,
  `scope: write`, `recentErrors: 0`.
- Live MCP calls from the installed canvas:
  `voo_status` -> `{"canvasConnected":true,"documentId":null}`;
  `inspect_layer_tree` -> `{"layers":[],"totalCount":0,"depth":4}`.

## Defects fixed in this candidate

1. `build.files` missing `src/**/*.js` (asar lacked `canvas_tools.js`).
2. Storyboard export did not return the rendered movie and read stale state.
3. `accept-storyboard.ps1` package root and 120 s request cap.
4. Acceptance runner sent the base64 MP4 back to the model.
5. Electron `file://` origin rejected by the loopback bridge.
6. Renderer runtime packages (`zustand`, `react`, `lucide-react`, ...) were
   devDependencies only, so the installed asar could not resolve them; moved to
   `dependencies` per the existing `rendererDependencies` list.

## Limits / owner decision inputs

- The full real-model Storyboard acceptance ran on the unpacked candidate; the
  installed copy was accepted with gateway, canvas and live MCP tool-call checks,
  not a second full model run.
- The harness re-approved shots after model edits (edits reset approval and the
  model has no approve tool); the model's tool choices were not supplied.
- The installer is unsigned. Upgrading the main application is the owner's
  decision; this record does not perform it.
