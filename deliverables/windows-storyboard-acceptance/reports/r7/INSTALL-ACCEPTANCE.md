# r7 Windows candidate installer - isolated install acceptance

Date: 2026-12-09
Host: Windows 11 Pro 10.0.26100 (192.168.3.16), accessed over SSH
Main installed app: PID 21460, `C:\Program Files\VOO Design` - **not closed, not replaced**

## Installer artifact

| Field | Value |
|---|---|
| Path | `C:\Data\voo_r7\release\VOO-Design-1.0.0-beta.16-win-x64-setup.exe` |
| Size | 146,212,929 B |
| SHA-256 | `7B7E5DF27CF55359CA91FBBCD98588E3AE7F552EF8F182BBA121D9325EA48DE2` |
| Target | NSIS x64, unsigned |

## Isolated install

- Silent install: `/S /D=C:\Data\r7_install` -> exit 0.
- Installed payload: `C:\Data\r7_install\VOO Create.exe` plus `resources\app.asar` (229,317,720 B).
- Launched with an isolated profile (`C:\Data\r7_install_profile`), CDP 9228, CLI bridge 4180.

## Acceptance checks on the installed copy

- `window.vooDesktop.mcpGateway` present; gateway IPC registered.
- Gateway: enabled, running, `http://127.0.0.1:8787/mcp`, scope `write`,
  **canvasConnected: true**, no recent errors.
- Real MCP calls through the installed app's gateway to its canvas:
  - `voo_status` -> `{"canvasConnected":true,"documentId":null}`
  - `inspect_layer_tree` -> `{"layers":[],"totalCount":0,"depth":4}` (new empty document)

## Packaging defects fixed for the installed candidate

The asar initially omitted renderer runtime packages that the Electron main
process imports. `zustand`, `react`, `react-dom`, `lucide-react`, `ag-psd`,
`canvaskit-wasm`, `fzstd`, `onnxruntime-web`, `prop-types` and `uzip` were moved
from `devDependencies` to `dependencies` (driven by the existing
`rendererDependencies` list), and the lockfile was regenerated. The asar then
contained 6064 entries instead of 3110.

## Honest limit

The full real-model Storyboard acceptance (Qwen choosing read/trim/transition/
subtitle/caption/export and producing MP4+SRT) was verified on the **identical
asar** in the unpacked candidate. The installed copy was accepted with the
gateway, canvas-connection and live MCP tool-call checks above; a second full
model run on the installed copy was not performed.
