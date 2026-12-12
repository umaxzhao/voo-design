# Linux release and acceptance (WSL)

Procedure used to build, package and accept the Linux desktop build. Expected
platform differences live in
[cross-platform-known-boundaries.md](cross-platform-known-boundaries.md);
this page is the repeatable flow.

## Environment

- WSL2 Ubuntu 22.04, x64. Node 22+ and a Rust toolchain on `PATH`.
- Tauri Linux dependencies: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`,
  `libayatana-appindicator3-dev`, `librsvg2-dev`, `libxdo-dev`, `libssl-dev`,
  `build-essential`, `pkg-config`.
- Acceptance tools: `xvfb`, `xdotool`, `imagemagick` (`import`, `convert`),
  `tesseract-ocr`, `desktop-file-utils`, `rpm`, `cpio`, `file`.
- Native open/save dialogs on Linux are backed by `zenity`; without it the
  Tauri dialog commands return `None` silently (no in-app fallback). The deb
  declares it as `Recommends` via `bundle.linux.deb.recommends`; AppImage and
  rpm carry no dependency metadata, so install `zenity` manually there.
  `fluxbox` (optional) lets the dialog take focus so Escape closes it.
- GUI runs headless under Xvfb (WSLg can start the window, but `import` cannot
  capture it). AppImages run without FUSE through self-extraction.
- Model assets are Git LFS objects (`vendor/client-models/*.onnx`). A plain
  checkout has 132-byte pointers and four tests fail on asset sizes
  (`client-upscale-models`, `local_engine_server` assets/mac package,
  `local_engine_client_and_ui`). Run `git lfs pull` (or copy the real files)
  before the full suite.

## Build

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
npm run build                     # vite frontend
cd src-tauri && cargo build --release
cd .. && tauri build --bundles appimage,deb,rpm
```

For a WebView-path acceptance artifact without the native editor, override the
pre-build step. `tauri-build` still requires the configured resource directory
to exist, so create it first:

```bash
mkdir -p src-tauri/resources/native-editor
tauri build --bundles appimage --config \
  '{"build":{"beforeBuildCommand":"npm run build && node scripts/build-tauri-cli-bridge.mjs"}}'
```

Artifacts: `src-tauri/target/release/bundle/{appimage,deb,rpm}/`.

## Package checks (no install)

Run these from the bundle directory (or use an absolute path): the artifact
name contains spaces.

```bash
# AppImage contents
./VOO\ Create-*.AppImage --appimage-extract
find squashfs-root/usr/share/mime -type f          # application-x-voo.xml
desktop-file-validate squashfs-root/*.desktop
ldd squashfs-root/usr/bin/voo-design-tauri | grep "not found"

# deb
dpkg-deb -c VOO\ Create-*.deb | grep -E "desktop|mime|usr/bin/|mcp"
dpkg-deb -I VOO\ Create-*.deb | grep Depends

# rpm
rpm2cpio VOO\ Create-*.rpm | cpio -idm
desktop-file-validate usr/share/applications/*.desktop
```

## AppImage desktop patch

Tauri leaves `Categories=` empty in the AppImage desktop entry and does not
accept `desktopTemplate` for AppImage. Run after bundling:

```bash
npm run patch:appimage -- "src-tauri/target/release/bundle/appimage/VOO Create-1.0.0-beta.16_amd64.AppImage"
```

- Sets `Categories=Graphics;2DGraphics;` and the product comment, repacks with
  `appimagetool`, verifies the entry and the MIME XML, then atomically replaces
  the file.
- Idempotent: a second run prints `already patched` and exits 0.
- Exits non-zero for a missing input, a non-AppImage file, a missing
  `APPIMAGETOOL`, or a checksum mismatch; the input is left untouched.
- `APPIMAGETOOL` selects the tool (otherwise cached under `.cache/` or
  downloaded); `APPIMAGETOOL_SHA256` pins it.
- Offline: without a cached tool it fails explicitly (`curl ... exited N`,
  exit 1) and leaves the input unchanged. With the tool cached, `appimagetool`
  also needs its AppImage runtime file cached; otherwise it fails explicitly
  too.

## Install acceptance (one-off environment)

```bash
dpkg -i VOO\ Create-*.deb
gio info sample.voo                  # application/x-voo
gio mime application/x-voo           # default: VOO Create.desktop
voo-design-tauri sample.voo          # opens the document
gio open sample.voo                  # opens the document
dpkg -r voo-create
```

Run GUI commands under Xvfb:

```bash
xvfb-run -a -s "-screen 0 1440x900x24" \
  env WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11 \
  voo-design-tauri sample.voo
```

## Functional acceptance

- Open a document from the command line, `gio open` and (with a registered
  default) `xdg-open`; the editor must show the document, not the welcome page.
- Drag-and-drop and file-input import: `node tests/e2e/video-file-import.e2e.mjs`.
- Export matrix (PPTX/PDF/SVG/PNG): `node tests/e2e/presentation-export-full-matrix.e2e.mjs`.
- Chinese text input (committed string) and a Chinese file name.
- Native open chooser: `VOO_DOCUMENT=<file.voo> scripts/linux-native-dialog-smoke.sh <AppImage>`
  opens the document, triggers Ctrl+O and closes the native chooser (needs
  Xvfb, xdotool, ImageMagick; fluxbox is used when available).
- Native save dialog: `VOO_DOCUMENT=<file.voo> scripts/linux-native-save-dialog-smoke.sh <AppImage>`
  exercises Ctrl+Shift+S through the Tauri File menu and closes the dialog.
- IME composition: `node tests/e2e/text-ime-composition.e2e.mjs` (simulated
  composition events; a real IME daemon is not available in WSL).
- OS-level drag-and-drop: the Xdnd transport works, but app-level insertion
  cannot be inspected in a release build. `WEBKIT_INSPECTOR_SERVER=127.0.0.1:9222`
  opens no port (Tauri release disables devtools) and the WebKit inspector is
  not CDP, so Playwright cannot attach. Use a debug/dev build with a WebKit
  inspector client if this must be verified.
- Full unit suite: `npm test` (last recorded at `3c16a84f`: 805 files, 6409 passed / 4 failed; the failures are baseline issues of the moving integration tree).

## Measured GUI matrix (WSL, AppImage)

| Scenario | Result |
| --- | --- |
| `GDK_SCALE=1`, 1440x900 | window and screenshot 1440x900; welcome text detected by OCR |
| `GDK_SCALE=2`, 2880x1800 | window and screenshot 2880x1800 (native 2x, 3504 colors vs 2848 at 1x); the same core UI strings are detected, no clipping |
| `GDK_SCALE=1 GDK_DPI_SCALE=1.5` | window 1440x900, layout intact, glyphs visibly blurry: GTK3 fractional scaling, not clipped content |
| No arguments | welcome page; window title `VOO Create`; `WM_CLASS` `voo-design-tauri`/`Voo-design-tauri` (matches `StartupWMClass`) |
| Window icon | `_NET_WM_ICON` is not set, but `WM_HINTS` carries an icon pixmap and mask; the desktop entry and the 512x512 hicolor icon are correct. Tauri's `WindowConfig` has no `icon` field, so the runtime decides: an upstream behavior, and desktop shells still use `StartupWMClass` plus the hicolor icon |
| `LANG=zh_CN.UTF-8` | UI in Chinese (OCR: 搜索 文件 草稿 / 今天 想 设计 什么 ? / 最 近) |
| Chinese file name under `zh_CN` | `/tmp/中文海报.voo` opens in the editor (poster rendered) |

## Evidence

Keep the command output, the package paths, and screenshots (mean/color/OCR
metrics are enough to prove a document rendered). Record the exact revision and
never mark an untested context as passed.

## Full acceptance record (2026-12-10, fresh worktree at `3c16a84f`)

Built from a clean checkout (`npm ci`, frontend build, `tauri build --bundles
appimage`, `patch:appimage`) and then run:

| Step | Result | Evidence |
| --- | --- | --- |
| `npm ci` | PASS | 586 packages, 11 s |
| frontend build | PASS | vite production build |
| `tauri build --bundles appimage` | PASS | 109,173,240 B AppImage |
| `patch:appimage` | PASS | Categories/Comment patched, MIME XML kept |
| native open dialog (`linux-native-dialog-smoke.sh`) | PASS | Root cause of the earlier SKIP: the welcome screen with no document does not mount the editor (`needsEditor = activeDocumentId || !welcomeOpen`), so the `voo:file-open` listener does not exist. With `VOO_DOCUMENT` opened, Ctrl+O reaches the handler and the native `Open file` chooser appears and closes (752 colors). The native menu accelerator still had to be removed for Ctrl+O to reach JS |
| native save dialog (`linux-native-save-dialog-smoke.sh`) | PASS | zenity chooser, 1296 colors, Escape closes it, document unchanged |
| open a `.voo` from the command line | PASS | screenshot mean 0.371, poster OCR (3 lines) |
| open a `.voo` with `gio open` | PASS | screenshot mean 0.371, poster OCR (3 lines) |
| HiDPI (`GDK_SCALE=2`) | PASS | window and screenshot 2880x1800 |
| `zh_CN.UTF-8` locale | PASS | Chinese OCR hit |
| related unit tests (5 files) | PASS | 35/35 |
| full unit suite | 6409 pass / 4 fail | `editor-check-plans` x2, `editor-svg-resources` x1, `integration-conflict-regressions` x1 - baseline inconsistencies of the moving integration tree, unrelated to this batch |

### Differences with the r8 sealing checklist

- r8 is the Windows acceptance package (`install/upgrade`, design generation,
  queue chip, storyboard) and is unsealed; this Linux record covers packaging,
  native dialogs, HiDPI, locale and file opening, which r8 does not.
- r8's open items (MANIFEST, installer identity, mojibake, revision binding)
  have no Linux counterpart, and the Linux items above have no r8 counterpart.
  There is no overlap to reconcile; each package needs its own seal.

## Real IME in WSL

Measured 2026-12-10: `ibus` + `ibus-libpinyin` install and run under
`dbus-run-session` + Xvfb with `GTK_IM_MODULE=ibus`, `QT_IM_MODULE=ibus`,
`XMODIFIERS=@im=ibus` and engine `libpinyin`.

- Typing `zhong` in a GTK entry shows the IBus candidate UI
  (`ibus-ui-gtk3`, `ibus-x11`, `ibus-xim`).
- Pressing space commits `中` into the entry (read from the entry output, not
  from OCR).

App-level acceptance (typing into the VOO canvas with a real IME) was attempted
but the automated window interaction was not reliable in the headless session;
`text-ime-composition.e2e.mjs` still covers the composition event path
synthetically. A real-IME app test needs a stable way to focus the AppImage
window and read canvas text back (OCR only today).

## Linux acceptance status

Authoritative summary; details are in the sections above and in
[cross-platform-known-boundaries.md](cross-platform-known-boundaries.md).

### PASS

| Area | Evidence |
| --- | --- |
| AppImage / deb / rpm build, MIME XML, desktop entry, icon, `patch:appimage` | package inspection, `desktop-file-validate`, deb install/uninstall |
| File opening: command line, `gio open`, `xdg-open` (with a default handler), Chinese file name | poster rendered (mean 0.38, OCR) |
| Native save dialog (`Ctrl+Shift+S`) | zenity chooser, Escape closes, document unchanged |
| Native open dialog (`Ctrl+O`, editor mounted) | `Open file` chooser opens and closes |
| HiDPI 2x, `zh_CN` UI, Chinese text input, IME composition events | GUI matrix and `text-ime-composition.e2e.mjs` |
| Export matrix PPTX / PDF / SVG / PNG | 22 pages, no hang |
| Web drag-and-drop and file-input import | `video-file-import.e2e.mjs` |
| Hardware and software canvas FPS | 60 FPS hardware vs 21.6-40.3 software at 1000 nodes |
| Unit suite | last full run: 6409 passed / 4 failed (baseline failures) |

### SKIP (reason)

| Item | Reason |
| --- | --- |
| OS-level file drop insertion | Xdnd transport verified, but app-level insertion needs a WebView debug channel; release disables devtools and the WebKit inspector is not CDP |
| Tray icon | Not implemented in the Tauri shell (`tauri` tray feature off, no code/config); headless Xvfb has no tray host |
| GLX path | `glxinfo -B` produced no output; only Chromium ANGLE was verified |
| Fractional scaling quality | GTK3 blurs at `GDK_DPI_SCALE=1.5`; layout is intact |

### Needs an external condition

| Item | Condition |
| --- | --- |
| Real IME in the app | the IME environment is verified in WSL (ibus + libpinyin); the app-level run still needs reliable window focus and a way to read canvas text |
| Native dialogs in a real session | a desktop session; `zenity` must be installed |
| AppImage installation via a desktop | a desktop environment and AppImage integration |
| Window controls / maximize | a real window manager |

### Owned by others

| Item | Owner |
| --- | --- |
| r8 acceptance sealing | r8 acceptance owner ([r8 checklist](r8-acceptance-sealing-checklist.md)) |
| `_NET_WM_ICON` absence | upstream GTK/Tauri behavior; documented |
| `component_property_apply` x3, `voo_design_skill_migration` x3 unit failures | the agents who refactored `component_properties.js` and `agent_skills.js` |

## Visual regression baselines (Linux)

`tests/e2e/ui-audit.e2e.mjs` keeps screenshots per platform under
`tests/e2e/ui-baselines/<platform>/` (darwin was the only one).

- `UPDATE_UI_BASELINES=1 node tests/e2e/ui-audit.e2e.mjs` created 46 Linux
  baselines (`baselinesCreated: 46`). They are real renders, not blank or
  crashed frames: dimensions match the configured widths (390x844, 768x1000,
  1440x1000), with e.g. `editor-empty.en.dark.1440` 1440x1000 / 1556 colors /
  mean 0.299 and light-theme frames around mean 0.54-0.75, 686-1923 colors.
- Gate rerun (`node tests/e2e/ui-audit.e2e.mjs`): `visualChanges: 0`,
  `screenshotsCompared: 46`, max pixel ratio 0.000082 -> the visual gate is
  green.
- The audit still exits 1 on 35 pre-existing layout findings (touch targets
  below 44 px, e.g. `agent-context-detach` 20x20, "Back to canvas" 101x28) and
  four not-applicable states (`editor-tool-options-menu`). Those are CSS issues
  in the shared tree, not a baseline problem.

## Windows + WSL matrix (2026-12-10)

The Windows SSH session runs in **session 0**. The desktop app starts there (the
process stays alive with a `.voo` argument) but WebView2 cannot create a window
(`MainWindowTitle` empty), screen capture fails with an invalid handle, and no
MCP gateway listens on 8790. `query session` shows an interactive `console`
(session 1), but reaching it needs `PsExec -i 1` or an RDP/WinRM tool that this
environment does not provide.

| Endpoint | open | save | export PNG/PDF | import FIG | Chinese input | GPU FPS |
| --- | --- | --- | --- | --- | --- | --- |
| Windows native (Tauri app) | SKIP | SKIP | SKIP | SKIP | SKIP | SKIP |
| WSL desktop (headless browser + AppImage) | PASS | PASS | PASS | PASS (File object) | FAIL | PASS |

- WSL details: editor mounted (`open: true`); `exportPng` returns a PNG data URL;
  22-page export matrix (PPTX/PDF/SVG/PNG) passed earlier; `.voo` import passes
  when a `File` object is passed (`{"success":true,"fileName":"form-poster.voo"}`);
  the native save dialog smoke passed.
- WSL FAIL/SKIP reasons: importing by *path* returns `canceled` (no native
  picker in the browser fixture); `addTextAt` creates a text node whose `text`
  reads `null` (needs investigation, recorded as FAIL, not passed); real IME
  composition in the app is not automatable (ibus/libpinyin works at system
  level, see above).
- GPU FPS: the headed run under WSLg on the RTX 3090 measured pan/zoom/drag at
  59.38 FPS, p95 16.9 ms (`VOO_FPS_HEADED=1`); headless falls back to
  SwiftShader. This belongs to the WSL endpoint; Windows native GPU is SKIP
  with the rest.
- Windows native needs: an interactive session (session 1) plus a way to drive
  and capture it (PsExec -i 1 or RDP automation), and the MCP gateway started in
  that session.

## Windows WebView2 data-directory error (investigation, 2026-12-10)

Owner screenshot: "Microsoft Edge cannot read or write its data directory:
`C:\Users\root\AppData\Local\run.voo.design.tauri\EBWebView`".

Measured on the Windows host:

| Check | Result |
| --- | --- |
| `C:\Users\root\AppData\Local\run.voo.design.tauri` | exists and is empty: no `EBWebView` (from WSL and from PowerShell: `Test-Path` false) |
| ACL of the parent directory | owner `BUILTIN\Administrators`; `NT AUTHORITY\SYSTEM`, `BUILTIN\Administrators`, `Umax\root` all FullControl |
| Session user | `Umax\root`, matching the directory owner group, so ownership is not the cause |
| Relaunch of `C:\Data\tauri_r8_app\voo-design-tauri.exe` | creates a WebView2 process with `--user-data-dir=C:\Users\root\AppData\Local\run.voo.design.tauri\EBWebView`, but `EBWebView` is still absent afterwards (empty-directory cleanup on exit, or the WebView could not persist) |
| The running main app | uses `C:\Users\umaxz\AppData\Local\run.voo.design.tauri\EBWebView` (owner `Umax\umaxz`), which is present and active |

Conclusion: the error is not a permission problem on that directory, and it is not the running main app. It is triggered by a second instance started under a different user context (`root`) whose WebView2 profile cannot be created or written persistently. Since `EBWebView` does not exist, there was nothing to back up or rename.

User-facing steps (to be confirmed by the owner on the interactive desktop):

1. Close every VOO window; check Task Manager for leftover `msedgewebview2.exe` and end them.
2. Start VOO as the same user that owns `C:\Users\umaxz\...` (the normal desktop shortcut), not as another account or as SYSTEM.
3. If the error persists, rename `C:\Users\<user>\AppData\Local\run.voo.design.tauri\EBWebView` to `EBWebView.bak` and restart; it is a cache, and projects are stored elsewhere.
4. Confirm with `Get-Acl` that the user has FullControl on the renamed parent.

What is still missing to reproduce it here: an interactive session (session 1) and the exact launch method and user that produced the screenshot.

## Windows web endpoint (Chrome over CDP, 2026-12-10)

Chrome on the Windows host (`--headless=new --remote-debugging-port=9334`),
driven by a Windows Node script with Playwright `connectOverCDP` (the WSL side
cannot reach the Windows loopback). Evidence: `C:\Data\win-accept\matrix-*.png`
and the exported `Design 1.png`.

| Step | Result |
| --- | --- |
| Open `https://voo.run/editor/` | PASS |
| New document | PASS |
| Draw rectangle | PASS |
| Select and move | PASS |
| Undo | PASS |
| Export PNG | PASS (`Design 1.png`, 21,916 B) |
| Chinese input (`insertText`) | PASS |
| Real IME | SKIP (no IME in headless Chrome) |

The Windows native desktop endpoint stays SKIP: the SSH session is session 0
and WebView2 cannot create a window there. The `EBWebView` error is from a
second instance in another user context, not from the main app (see the
WebView2 investigation above). GPU FPS on Windows native was therefore not
measured; the WSL endpoint covers the RTX 3090 numbers.

## addTextAt Chinese text (release/consolidate-3)

Reproduced on `a1a2bfec…`: `addTextAt({text:"中文验收"})` creates a text node
whose `text` reads `null` from both `getDocument().nodes` and `getNode()`.
Root cause: a pending style spread was applied *after* the node so a stale
`text` field of the style would win and erase the caller's text. The fix
re-applies the caller's `text` after the style spread.

- Regression test `tests/unit/add_text_at_text.test.js` (4 cases incl. empty
  creation) passes with the fix and relies on the spread order fix.
- Live browser retest on `0a31e2606` (editor confirmed mounted, Vite stable):
  text/pen/select all store `docText = 中文验收` and `getNodeText = 中文验收`,
  twice (two runs). Before the fix the same probe returned `null`. PASS.

## Windows + WSL matrix (2026-12-11, `0a31e2606`)

Windows reached from WSL via `powershell.exe`/`cmd.exe`:
`whoami = umax\root`, 102,940,545,024 B RAM, Windows build 10.0.26300,
RTX 3090 24,576 MiB. Windows Chrome (headless, CDP 9334) drove
`https://voo.run/editor/` from a Windows Node script
(`C:\Data\win-accept\win-matrix.cjs`); the installed Tauri app
(`C:\Program Files\VOO Design\voo-design-tauri.exe`) was also launched.

| Step | Windows Chrome (voo.run) | Windows native app | WSL (headless browser, local build) |
| --- | --- | --- | --- |
| Open editor | PASS | SKIP | PASS |
| New document | PASS | SKIP | PASS (reset doc) |
| Draw rectangle | PASS | SKIP | PASS |
| Select and move | PASS | SKIP | PASS |
| Undo | PASS | SKIP | PASS |
| Export PNG | PASS (`Design 1.png`, 21,916 B) | SKIP | PASS |
| Chinese input | PASS (`insertText`) | SKIP | PASS (`addTextAt`, two runs) |
| IME | SKIP (headless) | SKIP | synthetic composition PASS; real IME SKIP |

- Windows native is SKIP: the SSH session is session 0, WebView2 cannot create
  a window (`MainWindowTitle` empty after 20 s, `EBWebView` absent afterwards).
  There was no `EBWebView` to rename.
- WSL `undo` was FAIL in the programmatic probe because `addRectAt` uses
  `commit: false`. Retested with real pointer gestures (draw, drag, Ctrl+Z):
  node created at (50,50) 150x130, moved to (110,90), undo returned it to
  (50,50). Two consecutive runs. PASS.
- GPU FPS (WSL, RTX 3090, headed): this run reports the hardware renderer
  (`ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 3090))`) but the
  harness exits 1 before completing; earlier full runs measured
  pan/zoom/drag 59.38 FPS, p95 16.9 ms.

## Remaining items rechecked (2026-12-11)

- **Six previously failing unit tests: no longer present.** At
  `d62919043` the case files `component_property_apply.test.js` and
  `voo_design_skill_migration.test.js` no longer exist; the exports they
  expected are now present (`applyComponentProperties`,
  `resolveInstanceComponentProperties`, `getDefaultInstalledAgentSkills`,
  `ensureUniversalSkills`). Root cause was the earlier refactor commits that
  renamed/removed those exports; not a Linux issue, and nothing remains to run.
- **App-level OS drag-and-drop: still SKIP.** A debug (non-release) build was
  produced (`src-tauri/target/debug/voo-design-tauri`, 199 MB) and launched with
  `WEBKIT_INSPECTOR_SERVER=127.0.0.1:9222` under Xvfb/fluxbox: nothing listens on
  9222 and the app log has no inspector error. This Tauri build has no devtools
  feature flag in `Cargo.toml` (`tauri = { features = [] }`); enabling it and
  using a WebKit inspector client is required. The Xdnd transport itself is
  verified (see boundaries doc).
- **Tray icon**: still not implemented (no TrayIcon code/config; tray feature
  off); a tray host is also absent under fluxbox.

## Release candidate retest (release/consolidate-3, 2026-12-11)

Tested SHA `7eb371bfe9cdf68592e422c0b89fd721f53e487b` (the branch moved past
`79bce5e83` during the run; 1546 commits ahead of main). Fresh worktree,
`npm ci` 587 packages, `git lfs pull` OK (4,866,428 B).

| Item | Result |
| --- | --- |
| One-click GUI acceptance (`scripts/accept-linux.sh`) | PASS (all steps; one earlier run failed at `cargo metadata` because the toolchain was not on PATH - environment tooling, not the product) |
| Open / save dialogs | PASS / PASS |
| Page load (open document) | PASS (mean 0.369, poster OCR) |
| Export matrix (PPTX/PDF/SVG/PNG, 22 pages) | PASS |
| Full unit suite | 7753 passed / **11 failed**: `concurrent_editing_qa` x6, `kill_during_save_qa` x1, `ime_regression_e2e` x1, `draft_format_recovery_qa` x1, `bidi_visual_qa` x1, `adversarial_isolation_electron_safety` x1 |
| IME composition e2e | FAIL as a locator timeout (`textarea[aria-label="title"]` never visible); earlier revision passed with the same test, so this is a candidate regression to triage on the release branch, not a Linux tooling artifact |
| Previously named six tests | **No longer present.** Both files are gone and their expected exports (`applyComponentProperties`, `resolveInstanceComponentProperties`, `getDefaultInstalledAgentSkills`, `ensureUniversalSkills`) exist in the release tree. Nothing to classify as a Linux defect; vitest exits "No test files found" |
| GPU FPS (headed, RTX 3090) | not rerun this round |

No product code changed for this retest.

## Release consolidate retest 2 (4d37f49f1)

Built and tested at `4d37f49f1580b6620625b97cedd84cd0756d5f7c` (2026-12-11
23:33 +0800, "feat(agent): expire the cached balance and align guest hints"),
1546 commits ahead of main. The branch moved during the run
(`79bce5e83` -> `4d37f49f1`); this record is for `4d37f49f1`.

| Item | Result | Evidence |
| --- | --- | --- |
| One-click GUI acceptance | PASS | open/save dialogs, document open, 48 unit tests |
| Open dialog | PASS | `Open file`, 752 colors |
| Save dialog | PASS | zenity, 1267 colors, document unchanged |
| Open document (command line) | PASS | mean 0.369, poster OCR |
| Export matrix | PASS | 22 pages PPTX/PDF/SVG/PNG |
| Chinese `addTextAt` | PASS | `docText`/`getNodeText` = `中文验收` (two runs, previous round) |
| IME composition e2e | **FAIL (both runs)** | `textarea[aria-label="title"]` never visible. Diagnostic: double-click at (498.5, 337) on the 33x30 node creates no textarea and no contenteditable. Root cause: the editable overlay is not created for this interaction - a product regression on the release branch, not a Linux/headless artifact. Owner: the text-editing session owner |
| Previously named 11 failures | **2 still fail, 9 gone or fixed** | twice each: `adversarial_isolation_electron_safety` still fails but only because `VOO_LEAK_CHECK_PATH` is unset (test-harness precondition, not code); `bidi_visual_qa` still fails (vertical CJK diffRatio 0.046 > 0.02). The other 9 (concurrent editing x6, kill-during-save, draft recovery, IME regression file) now pass |

No product code changed for this retest.

## Acceptance V - code-level only (2026-12-12, no WSL)

This round ran on the owner's macOS arm64 host (Darwin 25.5.0). **WSL was not
reachable**: there is no `wsl.exe`, no `/mnt`, and no Linux GUI toolchain
(Xvfb, GTK/WebKit, xdotool, ImageMagick). No Linux AppImage/deb was built, no
Linux window was captured and no Linux GUI step is claimed as passed here.
The last real-WSL records above still stand at their recorded revisions.

What was verified locally instead:

| Check | Result | Command |
| --- | --- | --- |
| Full unit suite | PASS, 1003 files / 7823 tests | `VOO_LEAK_CHECK_PATH=/Users/umax npx vitest run` |
| Full unit suite without the leak-check path | 1 failure: `adversarial_isolation_electron_safety` throws because `VOO_LEAK_CHECK_PATH` is unset. This is a harness precondition, not a product failure; with the variable set the file passes 8/8 | `npx vitest run` |
| Linux-related unit files (menu accelerators, AppImage patch/compression, Tauri file IO, window chrome, release status) | PASS, 109 tests | see the file list in the run log |
| Bidi/complex-script visual parity (`bidi_visual_qa`) | PASS, 11/11, including vertical CJK short/long columns | `npx vitest run tests/unit/bidi_visual_qa.test.js` |
| IME regression browser cases | PASS, 6/6 | `npx vitest run tests/unit/ime_regression_e2e.test.js` |
| IME composition e2e (`text-ime-composition.e2e.mjs`) | PASS on macOS headless Chromium. This does not re-test Linux; the earlier Linux record at `4d37f49f1` failed with the textarea never becoming visible | `node tests/e2e/text-ime-composition.e2e.mjs` |

Fixes in this round (branch `work/linux-v-0205`):

- `d6febdbc9 fix(i18n)`: the SVG import warning notice used four keys that were
  missing from both dictionaries (`editor.importWarning`,
  `editor.importWarningMore`, and the `use-external-href` /
  `use-missing-target` reasons). The coverage test now enumerates the reason
  family, so a new reason cannot ship untranslated.
- `8785d281f test(ime)`: the parameterised browser IME cases inherited the 5 s
  default timeout and timed out under the full suite's parallel load even
  though they pass alone. They now have a 30 s timeout; the eight-file heavy
  group passed twice in a row.

Still not verified this round: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host.

## Acceptance VI - code-level only (2026-12-12, no WSL, branch `work/linux-vi-0207`)

Same environment limit as acceptance V: macOS arm64 (Darwin 25.5.0), no
`wsl.exe`, no `/mnt`, no Linux GUI toolchain and no Linux container/VM runtime.
**No Linux build, window, dialog, IME or GPU step was run or is claimed as
passed here.** The real-WSL records above still stand at their revisions.

Code-level checks on this branch:

| Check | Result | Command |
| --- | --- | --- |
| Full unit suite, twice in a row after the fixes | PASS, 1003 files / 7823 tests each run | `npx vitest run --reporter=dot` (dist built once by `scripts/ensure-dist.mjs`) |
| Full unit suite before the fixes | 1 failure and 1 unhandled error across runs: `adversarial_isolation_electron_safety` (leak-check precondition, missing `isVisible` on the window mock) and `node_at_point_spatial` (131 ms > 100 ms wall-clock cap under parallel load) | same command |
| Bidi/complex-script visual parity | PASS 11/11 on macOS. Vertical CJK diffRatio: long paragraph 0.0190, mixed orientation 0.0090, short column 0.0024 (`bidi_visual_qa`) | `npx vitest run tests/unit/bidi_visual_qa.test.js` |

Fixes in this round (each committed after its failing run):

- `dd181a8fe test(isolation)`: the leak check threw when
  `VOO_LEAK_CHECK_PATH` was unset, so a plain `vitest run` always failed. It now
  defaults to the checkout root (the path this check exists to keep out of the
  bundle); an explicit variable still wins.
- `83c40166b test(electron)`: `main.cjs` schedules a `show()` fallback 1.2 s
  after ready. The test finished first and the timer then threw
  `mainWindow.isVisible is not a function` as an unhandled error. The
  `BrowserWindow` mock now implements `isVisible()`.
- `217d1d072 test(spatial)`: the 200-query spatial hit test asserted an
  absolute 100 ms budget. It measured 131 ms when the suite ran in parallel even
  though the indexed path is ~1 ms versus ~100 ms for the linear scan. The test
  now compares the median indexed time against the median linear time (at least
  4x faster) and keeps the exact-result assertion.

Vertical CJK rendering difference (not fixed this round): the SVG exporter
keeps `writing-mode="vertical-rl"` while the canvas paints each glyph itself.
Measured in Chromium, the SVG glyph start positions agree with the canvas
em-box (0.5 px on both axes), so the residual pixel difference is glyph
rasterization, not layout. It is covered by the documented font-metrics
boundary in [cross-platform-known-boundaries.md](cross-platform-known-boundaries.md).
The earlier WSL run at `4d37f49f1` measured 0.046 against the 0.02 tolerance;
this round could not re-run that check on Linux and makes no claim that the
Linux gate is green.

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host.

## Acceptance VII - code-level only (2026-12-12, no WSL, branch `work/linux-vii-0235`)

Same environment limit as V and VI: macOS arm64 (Darwin 25.5.0) with no
`wsl.exe`, no `/mnt`, no Linux GUI toolchain and no Linux container or VM
runtime (no docker, podman, colima or lima). **No Linux build, window, dialog,
IME or GPU step was run or is claimed as passed here.** The real-WSL records
above still stand at their revisions.

Branch state: `origin/release/consolidate-3` merged in (already up to date,
no conflicts), then seven stability fixes on top.

Code-level checks on this branch:

| Check | Result | Command |
| --- | --- | --- |
| Full unit suite, twice in a row after the fixes | PASS, 1003 files / 7823 tests each run | `npx vitest run --reporter=dot` (dist built once by `scripts/ensure-dist.mjs`) |
| Full unit suite before the fixes (five runs) | one failure in four of five runs, always a different load-sensitive file | same command |

The failures reproduced under load, each passing in isolation:

| File | Symptom | Cause |
| --- | --- | --- |
| `html_pipeline/conversion` | 5 s timeout | Dynamic imports pull in `render_text_node.js`, ~1.2 s cold |
| `concurrent_editing_qa` | 5 s timeout | Several app instances plus real file writes, ~1 s alone |
| `draft_format_recovery_qa` | 5 s timeout | Real draft files, ~1.6 s alone |
| `kill_during_save_qa` | 5 s timeout | A killed writer process, ~1.2 s alone |
| `agent_skills_sources` | `72.5 < 50` assertion | One wall-clock burst sample; warm cost is 4-10 ms |

Fixes in this round (each committed after its failing run):

- `4c375a709 test(unit)`: the four suites above now use the repo's existing
  per-suite `{ timeout: 30_000 }` convention (as in `ime_regression_e2e` and
  `image_trace`) instead of the 5 s default.
- `c196cd99d test(skills)`: the performance cases take the minimum of seven
  rounds instead of one sample. Contention only adds time, so the minimum is
  the closest estimate of the real cost while a regression still fails every
  round. Budgets are unchanged. Measured calibration ratios were rejected: a
  tight numeric loop barely slows under load while the allocation-heavy filter
  slows ~10x, so a ratio could not tell a slow machine from a regression.

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host.

## Acceptance VIII - code-level only (2026-12-12, no WSL, branch `work/linux-viii-1907`)

Same environment limit as V, VI and VII: macOS arm64 (Darwin 25.5.0), no
`wsl.exe`, no `/mnt`, no Linux GUI toolchain and no Linux container/VM
runtime. **No Linux build, window, dialog, IME or GPU step was run or is
claimed as passed here.** The real-WSL records above still stand at their
revisions.

Branch state: `origin/release/consolidate-3` merged in twice (the second time
for the Playwright CI install and the canvas-perf harness); the merges were
textually clean but produced one semantic conflict, below.

Gap found: `src/canvas/components/editor_contextual_ai_input.jsx` declared
`isComposingEvent` twice. `73c039c20` added the import for the key handler and
`9e0ae9aee` (on the release branch) added the same import again after the
i18n import; git merged both lines. The module therefore failed to transform,
which took down `contextual_island`, the three taskbar suites, and
`ime_inputs_composition` (its Vite harness page returns 500 and every case
times out at 30 s). Root cause of it not being caught: the design gate
(`npm run lint:design`) is the only lint over this tree, and it filtered
ESLint messages by `ruleId === RULE_ID`. A parse error has no `ruleId`, so the
gate printed `design: clean` on a file that cannot compile.

Fixes in this round:

- `design/lint.cjs` + `scripts/check-design.mjs`: fatal (parse) messages are
  reported as a `syntax` finding instead of being dropped, through one shared
  `toFinding` mapping used by both the path and the tree code paths.
- The duplicated import in `editor_contextual_ai_input.jsx` was removed (the
  single import at line 6 stays).
- `tests/unit/design_gate_syntax_errors.test.js` pins both paths with a
  duplicated-import snippet; it failed before the change (`expected [] to have
  a length of 1`) and passes after.

| Check | Result | Command |
| --- | --- | --- |
| Design gate on the whole tree, before | PASS (wrong): `design: clean - 1720 file(s)` with an uncompilable file | `node scripts/check-design.mjs` |
| Design gate with the duplicate re-inserted, after | FAIL: `8:10 syntax Parsing error: Identifier 'isComposingEvent' has already been declared`, exit 1 | same |
| Design gate on the whole tree, after | PASS: `design: clean - 1720 file(s)` | same |
| Design gate self-test | PASS, 4/4 fault injections | `node scripts/check-design.mjs --self-test` |
| Affected unit files, twice in a row | PASS, 6 files / 39 tests each run | `npx vitest run tests/unit/design_gate_syntax_errors.test.js tests/unit/contextual_island.test.jsx tests/unit/editor_taskbar_web_ai.test.jsx tests/unit/editor_taskbar_selection_context.test.jsx tests/unit/editor_contextual_taskbar_repaint.test.jsx tests/unit/ime_inputs_composition.test.js` |
| `ime_composition_overlay`, `design_indexes_check` | PASS, 2 files / 3 tests | `npx vitest run tests/unit/ime_composition_overlay.test.js tests/unit/design_indexes_check.test.js` |

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host.

## Acceptance IX - code-level only (2026-12-12, no WSL, branch `work/linux-ix-0343`)

Same environment limit as V-VIII: macOS arm64 (Darwin 25.5.0), no `wsl.exe`,
no `/mnt`, no Linux GUI toolchain and no Linux container/VM runtime. **No Linux
build, window, dialog, IME or GPU step was run or is claimed as passed here.**
The real-WSL records above still stand at their revisions.

Branch state: `origin/release/consolidate-3` merged in (already fetched first;
the merge was textually clean, no conflicts), then one fix on top.

Gap found: in the Tauri shell (the Linux desktop build) the title bar
maximize/restore button never changed its icon or label. `useWindowControls`
only accepts the state from a `{ maximized }` result
(`typeof result?.maximized === "boolean"`), but the bridge's `toggleMaximize`
returned the raw `plugin:window|toggle_maximize` result, which is `null`. The
Electron path (`electron/window-chrome.cjs`) does return `{ maximized }`, so
this was Tauri/Linux only. No test pinned the Tauri window-control contract;
`tests/e2e/desktop-window-controls.e2e.mjs` stubs a bridge that already returns
`{ maximized }`, so it could not catch it.

Fix in this round:

- `src/shared/tauri_desktop_bridge.js`: `toggleMaximize` awaits the toggle and
  returns `{ maximized: Boolean(await plugin:window|is_maximized) }`, matching
  the Electron contract.
- `tests/unit/tauri_window_controls.test.js` pins it: it failed before the
  change (`expected null to deeply equal { maximized: true }` and the same for
  `false`) and passes after.

| Check | Result | Command |
| --- | --- | --- |
| New contract test, before the fix | FAIL, 2/2 (`expected null to deeply equal { maximized: ... }`) | `npx vitest run tests/unit/tauri_window_controls.test.js` |
| New contract test, after | PASS, 2/2 | same |
| Related Linux/Tauri/window title bar suites, twice in a row | PASS, 13 files / 96 tests each run | `npx vitest run tests/unit/tauri_window_controls.test.js tests/unit/tauri_desktop_file_io.test.js tests/unit/window_chrome.test.js tests/unit/window-chrome.test.js tests/unit/linux_menu_accelerators.test.js tests/unit/platform_router.test.js tests/unit/workspace_platform_badge.test.js tests/unit/titlebar_actions.test.jsx tests/unit/titlebar_hit_targets.test.jsx tests/unit/desktop-release.test.js tests/unit/appimage_compression.test.js tests/unit/patch_appimage_desktop.test.js tests/unit/gpu_memory.test.js` |
| Design gate on the whole tree | PASS: `design: clean - 1720 file(s)` | `node scripts/check-design.mjs` |
| Design indexes | PASS: stringers 301/301, getdesign 26/26, 0 problems | `npm run check:indexes` |

Not measured here: the same icon behavior in a real Linux window manager (the
`plugin:window|is_maximized` round trip is only asserted against a mocked
invoke), and Tauri's resize event, which the bridge does not subscribe to
(`onMaximizedChange` is a no-op), so a maximize done by the window manager or a
title bar double-click is still only reflected by the Electron path. Both need
a WSL/Linux host.

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host.

## Acceptance X - code-level only (2026-12-12, no WSL, branch `work/linux-x-0359`)

Same environment limit as V-IX: macOS arm64 (Darwin 25.5.0), no `wsl.exe`,
no `/mnt`, no Linux GUI toolchain and no Linux container/VM runtime. **No Linux
build, window, dialog, IME or GPU step was run or is claimed as passed here.**
The real-WSL records above still stand at their revisions.

Branch state: `origin/release/consolidate-3` (`d4f53adc6`) merged in; one
content conflict in `scripts/editor-module-catalog.mjs` (both sides appended
feature names to the same line). Resolved as the union: `camera-lod-settle`
from the release branch plus `editor-grid-panels`, keeping the branch's
`resume-export` and `canvas-handle-boundary`. `node scripts/editor-module-catalog.mjs --check`
is silent and the design gate is clean afterwards.

Gap found (the one Acceptance IX left open): the Tauri shell never pushed the
maximize state. `onMaximizedChange` in `src/shared/tauri_desktop_bridge.js` was
`() => () => {}`, while `useWindowControls` subscribes to it to keep the title
bar icon honest. So a maximize done without the buttons - a title bar
double-click on the drag region, a keyboard shortcut, or a tiling compositor -
left the Linux title bar showing "Maximize" on a maximized window (and the
reverse after a restore) until the window was toggled again. Electron is not
affected: `electron/window-chrome.cjs` forwards the native `maximize` /
`unmaximize` events as `window:maximized`.

Fix in this round:

- `src/shared/tauri_desktop_bridge.js`: `onMaximizedChange(handler)` subscribes
  to the WebView `resize` event and re-reads `plugin:window|is_maximized`,
  calling `handler(Boolean(value))`; it returns a function that removes the
  listener. The state is re-read rather than inferred from the window size, and
  a failed invoke is swallowed like the other optional bridge calls. This needs
  no new Rust code or capability (`core:window:allow-is-maximized` is already
  granted in `src-tauri/capabilities/default.json`).
- `tests/unit/tauri_window_controls.test.js`: a third case pins the push and its
  unsubscribe. It failed before the change (`expected 'undefined' to be
  'function'`) and passes after.

| Check | Result | Command |
| --- | --- | --- |
| New push test, before the fix | FAIL, 1/3 (`expected 'undefined' to be 'function'`) | `npx vitest run tests/unit/tauri_window_controls.test.js` |
| New push test, after | PASS, 3/3 | same |
| Related Linux/Tauri/window title bar suites, twice in a row | PASS, 13 files / 97 tests each run | `npx vitest run tests/unit/tauri_window_controls.test.js tests/unit/tauri_desktop_file_io.test.js tests/unit/window_chrome.test.js tests/unit/window-chrome.test.js tests/unit/linux_menu_accelerators.test.js tests/unit/platform_router.test.js tests/unit/workspace_platform_badge.test.js tests/unit/titlebar_actions.test.jsx tests/unit/titlebar_hit_targets.test.jsx tests/unit/desktop-release.test.js tests/unit/appimage_compression.test.js tests/unit/patch_appimage_desktop.test.js tests/unit/gpu_memory.test.js` |
| Design gate on the whole tree | PASS: `design: clean - 1721 file(s)` | `node scripts/check-design.mjs` |
| Design indexes | PASS: stringers 301/301, getdesign 26/26, 0 problems | `npm run check:indexes` |

Not measured here: whether the WebKitGTK `resize` event actually fires for a
window-manager maximize on a real Linux desktop (it is the standard signal for
a geometry change, but only a mocked listener is exercised here), the latency
between the compositor change and the icon update, and the real window manager
behavior itself. They need a WSL/Linux host.

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host.

## Acceptance XI - code-level only (2026-12-12, no WSL, branch `work/linux-xi-0408`)

Same environment limit as V-X: macOS arm64 (Darwin 25.5.0), no `wsl.exe`,
no `/mnt`, no Linux GUI toolchain and no Linux container/VM runtime. **No Linux
build, window, dialog, IME or GPU step was run or is claimed as passed here.**
The real-WSL records above still stand at their revisions.

Branch state: `origin/release/consolidate-3` (`d4f53adc6`) is already an
ancestor of HEAD, so nothing was merged this round.

Gap found (the race Acceptance X left open behind its resize push): the resize
read could land out of order. A resize drag emits many `resize` events and
every read is an async IPC round trip to `plugin:window|is_maximized`, with no
ordering between the replies. An older read resolving after a newer one (for
example the read from before a restore resolving after the read from after it)
pushed the stale state back onto the handler, so the Linux title bar icon could
flip to the state before the compositor change. The handler also called
`tauriInvoke` directly, so a synchronous invoke failure escaped the resize
listener instead of being swallowed like the other optional bridge calls.

Fix in this round:

- `src/shared/tauri_desktop_bridge.js`: `onMaximizedChange` numbers each read
  and only delivers the newest one (`read === latestRead`); the invoke runs in a
  deferred chain, so a synchronous failure becomes a rejection and is caught.
- `tests/unit/tauri_window_controls.test.js`: a fourth case, two resizes with
  deferred replies, the newer resolving first and the older last. It failed
  before the change (`expected [ false, true ] to deeply equal [ false ]`) and
  passes after.

| Check | Result | Command |
| --- | --- | --- |
| New ordering test, before the fix | FAIL, 1/4 (`expected [ false, true ] to deeply equal [ false ]`) | `npx vitest run tests/unit/tauri_window_controls.test.js` |
| New ordering test, after | PASS, 4/4 | same |
| Related Linux/Tauri/window title bar suites, twice in a row | PASS, 13 files / 98 tests each run | `npx vitest run tests/unit/tauri_window_controls.test.js tests/unit/tauri_desktop_file_io.test.js tests/unit/window_chrome.test.js tests/unit/window-chrome.test.js tests/unit/linux_menu_accelerators.test.js tests/unit/platform_router.test.js tests/unit/workspace_platform_badge.test.js tests/unit/titlebar_actions.test.jsx tests/unit/titlebar_hit_targets.test.jsx tests/unit/desktop-release.test.js tests/unit/appimage_compression.test.js tests/unit/patch_appimage_desktop.test.js tests/unit/gpu_memory.test.js` |
| Design gate on the whole tree | PASS: `design: clean - 1721 file(s)` | `node scripts/check-design.mjs` |
| Design indexes | PASS: stringers 301/301, getdesign 26/26, 0 problems | `npm run check:indexes` |

Not measured here: the reply ordering of the real WebKitGTK IPC channel and
whether a window-manager maximize emits `resize` at all; both are only
exercised against a mocked invoke. They need a WSL/Linux host.

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host.

## Acceptance XII - real Linux host, code-level unit run (2026-12-12, branch `work/linux-xii-0412`)

Unlike V-XI this round had a real Linux host: a remote Ubuntu x86_64 machine
(`pt`, ext4, Node 20.20.2) reached over SSH. The checkout was synced there
(`rsync`, no `.git`), `npm ci` installed the Linux dependencies, and the unit
suite ran on Linux itself. No Linux packaging, GUI window, native dialog, IME
or GPU step was run: the host is headless with no AppImage build and no GPU, so
those stay unverified as before.

Branch state: `origin/release/consolidate-3` merged in (two commits, textually
clean), then one fix on top.

Baseline on Linux before the fix: `npm test` = 10 failed files / 21 failed
tests of 7835 (996 passed files). Most are environment limits, not product
defects: no Playwright Chromium (the three IME files), no ffprobe on macOS (the
Windows verifier's fixtures rely on a structural-only fallback that only
engages when ffprobe is *absent*; on Linux ffprobe 4.4 is installed and
correctly rejects a synthetic MP4 with no real moov atom), no `.git` in the
synced tree (`module-import-integrity`), and a couple of config-catalog
failures (`editor-check-plans`, `integration-conflict-regressions`) that also
implicate the module catalog's duplicate `editor-grid-panels` entry.

Gap found and fixed: `scanLlmModelDir` cached a directory listing keyed only on
the directory's `mtimeMs`. On the Linux host a new file in a directory did not
change the directory mtime within one tick (coarse timestamp granularity), so a
newly downloaded GGUF shard was invisible until something else touched the
directory. The stale scan then also mis-decided the planned model
(`local_engine_model_choice` two failures, reproducible in isolation on Linux,
not on macOS).

Fix in this round:

- `electron/local_engine_server.js`: a cache hit now also re-checks that the
  directory still lists exactly the cached GGUF names (`cachedListingIsCurrent`),
  so a same-tick change is rescanned instead of served from the cache.
- `tests/unit/local_engine_model_choice.test.js`: a case pins it by pinning the
  directory mtime to the cached one while a file appears. It failed before the
  fix (`expected [ 'a.gguf' ] to deeply equal [ 'a.gguf', 'b.gguf' ]`) and
  passes after. The two existing cases also failed on Linux before the fix.

| Check | Result | Command (on `pt`) |
| --- | --- | --- |
| New coarse-timestamp test, before the fix | FAIL, 1/3 (`expected [ 'a.gguf' ] to deeply equal [ 'a.gguf', 'b.gguf' ]`) | `npx vitest run tests/unit/local_engine_model_choice.test.js` |
| New coarse-timestamp test, after | PASS, 16/16 | same |
| Local-engine related suites, twice in a row | PASS, 7 files / 68 tests each run | `npx vitest run tests/unit/local_engine_model_choice.test.js tests/unit/local_engine_server.test.js tests/unit/local_engine_client_and_ui.test.jsx tests/unit/local_engine_video_backend.test.js tests/unit/local_engine_unlimited_svg.test.js tests/unit/local_models_audit.test.js tests/unit/unified_voo_storage.test.js` |
| Design gate on the whole tree | PASS: `design: clean - 1721 file(s)` | `node scripts/check-design.mjs` |

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host with a display and a built app.

## Acceptance XIV - real Linux host, full unit suite (2026-12-12, branch `work/linux-xiv-0445`)

This round ran the whole unit suite on the same remote Ubuntu x86_64 host
(`pt`, Node 20.20.2, ffprobe 4.4.2). The checkout was synced over SSH without
`.git`, `node_modules` was reused from the previous round, and no Linux
packaging, GUI window, native dialog, IME or GPU step was run (the host is
headless), so those stay unverified as before.

Branch state: `origin/release/consolidate-3` (`1a95bdf74`) is already an
ancestor of HEAD, so nothing was merged this round.

Baseline on Linux: `npm test` = 7 failed files / 16 failed tests of 7837 (999
passed files). Most are environment limits, not product defects: no
Playwright Chromium (`bidi_visual_qa`, the three IME files), no `.git` in the
synced tree (`module-import-integrity`), a 5s timeout under load
(`figma-export-roundtrip`), and a Node-version race in
`local_upscale_cancel_timeout` (the cancellation poll runs before the mocked
`shouldStop` flips; reproducible in isolation, not in this round's scope).

Gap found and fixed: `tests/unit/windows_acceptance_verifier.test.js` was
host-dependent. Its MP4 fixture was a 240-byte hand-built header blob that only
satisfies the verifier's structural checks. `verify-acceptance-report.mjs`
probes the MP4 whenever `ffprobe` exists, so the same tests passed on macOS
(no `ffprobe` on `PATH`, structural-only fallback) and failed on Linux with
`ffprobe failed: ... moov atom not found`. That is the intended behaviour of
the verifier, so the fixture was wrong, not the product.

Fix in this round:

- `tests/unit/windows_acceptance_verifier.test.js`: the fixture (and the
  package-check case) now use the tracked, decodable
  `tests/fixtures/media/multi-audio.mp4` (video + two audio tracks), and a new
  case asserts that the fixture MP4 is decodable by `ffprobe` on hosts that
  have it. The new case failed before the change
  (`AssertionError: ... moov atom not found`) and passes after; the three
  previously failing cases pass too.

| Check | Result | Command (on `pt`) |
| --- | --- | --- |
| New decodable-fixture test, before the fix | FAIL, 1/6 (`AssertionError: [mov,mp4,...] moov atom not found`) | `npx vitest run tests/unit/windows_acceptance_verifier.test.js` |
| Verifier suite, after the fix, twice in a row | PASS, 6/6 each run | same |
| Related media/acceptance suites, twice in a row | PASS, 4 files / 13 tests each run | `npx vitest run tests/unit/mp4_audio_decode.test.js tests/unit/mp4_audio_tracks.test.js tests/unit/windows_acceptance_verifier.test.js tests/unit/check_acceptance_state.test.js` |
| Design gate on the whole tree | PASS: `design: clean - 1721 file(s)` | `node scripts/check-design.mjs` |

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host with a display and a built app.

## Acceptance XVI - real Linux host, full unit suite (2026-12-12, branch `work/linux-xvi-0621`)

Ran on the same remote Ubuntu x86_64 host (`pt`, Node 20.20.2, ffprobe 4.4.2,
headless, no GPU). The checkout was synced over SSH without `.git`, and no
Linux packaging, GUI window, native dialog, IME or GPU step was run, so those
stay unverified as before.

Branch state: `origin/release/consolidate-3` (`1a95bdf74`) is already an
ancestor of HEAD, so nothing was merged this round.

Full suite on Linux (`npx vitest run`): 5 failed files / 12 failed tests of
7839 (1001 passed files). The remaining failures are environment limits, not
product defects: no Playwright Chromium (`bidi_visual_qa`, the three IME
files) and no `.git` in the synced tree (`module-import-integrity` shells out
to `git ls-files`).

Gap found and fixed: `figma-export-roundtrip` "reads a large document back
whole" builds and re-reads a 20,002-layer document (10 frames x 2000 rects).
In isolation the case takes ~2.2s (`toVooFileStreaming` for 20k nodes is
~1.2s of scene mapping, and a CPU profile shows ~32% GC plus ~22% in the
per-node rect builder), but under the full suite's parallel load it measured
7087ms and hit the 5s default timeout. That is the suite's own heavy-test
category, not a product regression, so it gets the repo's existing 30s
convention (as in `ime_regression_e2e`, `image_trace`, `concurrent_editing_qa`)
rather than a raised default for every file.

Fix in this round:

- `tests/unit/figma/figma-export-roundtrip.test.js`: the case uses
  `{ timeout: 30_000 }`. Assertions are unchanged; before the change it failed
  on Linux with `Test timed out in 5000ms` (7087ms) in the full run.

| Check | Result | Command (on `pt`) |
| --- | --- | --- |
| Full suite before the fix | 7 failed files / 14 failed tests of 7839, incl. `figma-export-roundtrip` (7087ms, 5s timeout) | `npx vitest run` |
| The large-document case alone, before | PASS, ~2.2s each of 5 runs (only the parallel load pushes it over 5s) | `npx vitest run tests/unit/figma/figma-export-roundtrip.test.js -t "reads a large document back whole"` |
| Figma roundtrip suite, after, twice in a row | PASS, 73/73 each run (`reads a large document back whole` 2348ms / 2163ms) | `npx vitest run tests/unit/figma/figma-export-roundtrip.test.js` |
| Full suite after | 5 failed files / 12 failed tests of 7839; `figma-export-roundtrip` no longer fails | `npx vitest run` |
| Design gate on the whole tree | PASS: `design: clean - 1721 file(s)` | `node scripts/check-design.mjs` |

Environment notes for a repeat run: the synced tree needs
`vendor/voo-canvas-core/dist` (it is not covered by the rsync exclude list but
was missing on the first sync, which makes `npm run pretest` fail in
`ensure-dist` with `Failed to resolve entry for package "@voo/canvas-core"`),
and `npm run pretest` builds `dist/` once before the suite.

Still not verified: Linux packaging, native dialogs, Linux GUI
rendering/HiDPI, real IME on Linux, hardware GPU FPS. They need a WSL/Linux
host with a display and a built app.
