# Cross-platform known boundaries

Differences that are expected between platforms and must not be re-reported as
defects. Each entry records what differs, the measured evidence, and how to
tell a boundary from a real regression.

## Font metrics and text rasterization (macOS vs Linux)

**Boundary.** `system-ui` resolves to a different font on each platform
(macOS: SF via `-apple-system`; Linux: the installed fallback, e.g.
DejaVu/Liberation). Text measurement and glyph rasterization therefore differ
even for the same document, but document structure does not.

**Evidence** (2026-12-10, working tree `eff589f2`; headless Chromium served by
the repo's Vite dev server; deterministic 600x400 deck, 3 slides, each with a
32 px text node and a rectangle; `.voo` encoded/decoded with the production
`voo_binary` codec, imported through `loadVooProject`, exported through the
real PPTX dialog and the editor PNG export):

| Record | macOS arm64 | Linux x64 (WSL2) |
| --- | --- | --- |
| `.voo` bytes / SHA-256 | 21237 / `cfc848a1…` | 21237 / `cfc848a1…` (identical) |
| `.voo` page structure | owner + 3 slides | identical |
| measured text width | 164 px | 197 px |
| PPTX slides / notes / media | 3 / 6 / 0 | 3 / 6 / 0 |
| PPTX per-slide native structure | (0 pics, 1 group, 1 text) x3 | identical |
| PPTX zip entries with equal hash | 25 of 26 | only `slide1.xml` differs |
| PPTX text box width | 3332397 EMU | 4002940 EMU |
| PPTX text still editable | yes | yes |
| PNG size | 600x400 | 600x400 |
| PNG pixel SHA-256 | `c64ec3b9…` | `2251cd6c…` |
| PNG non-white pixels | 25603 | 25620 |

**Why this is not a defect.** The `.voo` container is byte-identical, page and
slide structure, media count, notes and text editability match, and the only
differing values are derived from text measurement. Exports are deterministic
within one platform (two runs give identical hashes).

**How to classify a future difference.**

- Boundary: structure, page count, PPTX entry set, text editability and `.voo`
  bytes agree; differences are limited to text extents and rasterized pixels.
- Defect: a page is rasterized instead of exported as editable objects, a node
  disappears, media/notes counts change, or `.voo` bytes differ for the same
  deterministic input.

**Out of scope.** FPS numbers under software rendering (SwiftShader) are an
environment boundary of their own and are recorded separately under
`docs/performance/`.

## GUI startup and screen capture in WSL

**Measured** (2026-12-10, WSL2, AppImage `VOO Create_1.0.0-beta.16_amd64.AppImage`):

| Check | Result |
| --- | --- |
| Window creation on WSLg (`DISPLAY=:0`) | passes: process alive, `xdotool` finds window `VOO Create`, geometry 1440x900 |
| Window creation under Xvfb | passes: same window, screenshot captured (1778 colors, mean 0.065) |
| Screenshot on WSLg via `import -window` | fails: `unable to read X window image: Resource temporarily unavailable`; window position reported as negative offsets |
| HiDPI (`GDK_SCALE=2`, Xvfb 2880x1800) | window and screenshot both 2880x1800; at `GDK_SCALE=1` both 1440x900 |
| AppImage without FUSE | runs: no `fusermount` in WSL, the runtime falls back to self-extraction |
| Package contents | desktop file, `.DirIcon`/PNG, `usr/bin/voo-design-tauri`, MCP resources at `usr/lib/VOO Create/mcp` |
| `ldd` of the bundled binary | no missing shared libraries |

The WSLg capture failure is a property of the headless WSLg compositor, not of
the app: the same window is captured normally under Xvfb. Gdk "no seat"
warnings in a headless session are expected.

## Linux AppImage packaging

**Measured** (2026-12-10, AppImage built by `tauri build --bundles appimage`):

| Item | Result |
| --- | --- |
| Desktop entry | present; `Exec=voo-design-tauri %F`, `Icon=voo-design-tauri`, `MimeType=application/x-voo`, `StartupWMClass=voo-design-tauri`, `Type=Application` |
| `Categories` | empty in the Tauri-generated file. `desktopTemplate` is rejected for AppImage (schema), and `appimage.files` is copied before the desktop file is written. The verified workaround is now automated: `npm run patch:appimage -- <AppImage>` extracts, patches `Categories=Graphics;2DGraphics;` and the comment, repacks with appimagetool, verifies the entry/MIME XML, and atomically replaces the file. It is idempotent and exits non-zero on failure; a real AppImage was patched and still opens documents |
| Icons | `voo-design-tauri.png` at the AppDir root and `usr/share/icons/hicolor/512x512/apps/voo-design-tauri.png` |
| MIME definition | `usr/share/mime/packages/application-x-voo.xml` is shipped from `src-tauri/linux/application-x-voo.xml` via `bundle.linux.appimage.files` (also configured for deb/rpm); it declares the `*.voo` glob and the `VOOBIN01` magic |
| FUSE | absent in WSL; the AppImage runtime self-extracts and the app starts (window 1440x900 verified) |
| File open from the shell | fixed: `.voo` arguments are queued in Rust on every platform and drained by the WebView frontend. Verified with a current-tree AppImage: `VOO Create /path/form-poster.voo` and `gio open form-poster.voo` both enter the editor (OCR: "FORM / DESIGN CULTURE", "Less noise. More form."; mean 0.38 vs 0.065 for the welcome screen) |
| `xdg-open` dispatch | works once `application/x-voo` has a registered default (`gio mime application/x-voo voo-design-tauri.desktop`) and `XDG_CURRENT_DESKTOP` is set: exit 0, document opened (mean 0.38, poster OCR). Without a default handler it exits 3 and falls back to a browser. `gio open` is the simpler, recommended path |
| deb / rpm structure | built with `tauri build --bundles appimage,deb,rpm`: both contain `usr/bin/voo-design-tauri`, the MCP resources, the desktop file, `usr/share/mime/packages/application-x-voo.xml` and the 512x512 icon. The rpm was unpacked with `rpm2cpio | cpio`; its desktop entry validates clean with `desktop-file-validate` (same empty `Categories`, expected) |
| deb install / uninstall (WSL) | `dpkg -i` succeeds with `Depends: libwebkit2gtk-4.1-0, libgtk-3-0` already satisfied; triggers update the icon, desktop and MIME caches. After install: `.voo` is `application/x-voo`, the default handler is `VOO Create.desktop`, the 512x512 icon and MIME XML are present, the installed binary opens the poster from the command line (mean 0.380104) and `gio open` also opens it (mean 0.380093). `dpkg -r` removes the binary and MIME XML cleanly |
| Web drag and drop | `video-file-import.e2e.mjs` drops real `DragEvent`/`DataTransfer` files on the artboard and passes on Linux (mixed extension-only drop and unsupported formats too) |
| Chinese text input | `keyboard.insertText("中文海报测试")` in a text node, node value read back exactly; passes on Linux |
| Chinese file name | `/tmp/中文海报.voo` opened through the AppImage command line; poster rendered (mean 0.38016, poster OCR) |
| Native open dialog | `VOO_DOCUMENT=<file.voo> scripts/linux-native-dialog-smoke.sh <AppImage>` triggers Ctrl+O with the editor mounted; the native `Open file` chooser opens (752 colors) and closes |
| Native save dialog | Ctrl+Shift+S (Tauri File menu accelerator; a WebView keydown fallback also maps Ctrl/Cmd+S and Shift+S) opens the zenity chooser (1244 colors) and Escape closes it under fluxbox. Needs `zenity`: the deb now declares it as `Recommends`, AppImage/rpm do not. Reproduce with `VOO_DOCUMENT=<file.voo> scripts/linux-native-save-dialog-smoke.sh <AppImage>` |
| IME composition | `text-ime-composition.e2e.mjs` passes on Linux: intermediate composition text, caret, Escape during composition and `compositionend` (`during {text:"A中B",caret:2}`). A real IME daemon (ibus/fcitx) is not available in WSL, so only the composition event path is verified |
| Export matrix | `presentation-export-full-matrix.e2e.mjs` on Linux: 22 pages, PPTX 166232 B / 22 slides / 22 notes / 4 media / 3 reported fallbacks, PDF 179971 B / 22 pages, SVG 916 B, PNG 9292 B, no hang |

## Follow-ups for the unverified items

- `Categories`: automate the verified extract/patch/appimagetool repack, or publish a deb/rpm, where `desktopTemplate` is supported; otherwise request AppImage template support upstream.
- WSLg screenshots: capture under Xvfb (works today), or use a Wayland screencopy tool; `import` cannot read the WSLg window.
- Native file dialog: the open chooser is covered by the Ctrl+O smoke; the web native menu accelerator is removed because it swallowed Ctrl+O, and the WebView delivers the shortcut instead.
- Drag and drop: the web layer is verified; OS-level drops still need a real file manager or an Xdnd source (`xdotool` cannot inject a file drop).
- File open on Linux: fixed for the WebView path; re-check with the native editor bundled (arguments are forwarded to it as well).

## Not yet measured

Recorded so they are not mistaken for verified behavior:

- OS-level file drag-and-drop: the Xdnd transport is verified (a GTK source offers `text/uri-list` and the app accepts the drop with `GDK_ACTION_COPY`), but the dropped file was not observed to be inserted (no canvas pixel change), so app-level handling of OS drops is unverified. The web-level drop path is covered by `tests/e2e/video-file-import.e2e.mjs`. Inspecting the app-level drop needs a WebView debug channel: `WEBKIT_INSPECTOR_SERVER=127.0.0.1:9222` on the release AppImage opens no port (Tauri release disables devtools), and the WebKit remote inspector is not CDP, so Playwright cannot attach. A debug/dev build plus a WebKit inspector client would be required
- window controls, title bar and maximize state under a real window manager
- tray icon: not implemented in the Tauri shell. Evidence: no `TrayIcon`/tray config or capability in `src-tauri`, `src`, `electron` or `scripts`; `tauri = { features = [] }` (the `tray-icon` feature is off); `tray-icon` appears only as a locked transitive crate in `Cargo.lock`. Headless Xvfb also has no tray host
- AppImage installation via a desktop environment (desktop entry, icon cache)

## Hardware GPU in WSL

Measured 2026-12-10 (WSL2, Windows host with an NVIDIA RTX 3090):

- WSL exposes `/dev/dxg` and the NVIDIA user-mode libraries in `/usr/lib/wsl/lib`.
- Headed Chromium under WSLg (`DISPLAY=:0`) with
  `--enable-gpu --use-gl=angle --use-angle=gl --ignore-gpu-blocklist` reports
  WebGL renderer `ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 3090),
  OpenGL 4.2)` and ~59.7 rAF FPS at 1440x900. Headless Chromium (with or
  without the flags) currently falls back to SwiftShader
  (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader ...))`), so hardware WebGL needs
  the headed mode.
- The canvas FPS harness measures the same way with `VOO_FPS_HEADED=1`:
  at 1000 nodes pan/zoom/drag are 59.38 FPS each with p95 16.9 ms on the
  RTX 3090.
- `glxinfo -B` on the WSLg display produced no output in this shell, so GLX
  itself is unverified; the WebGL evidence above comes from Chromium's ANGLE
  path.

Canvas FPS at 1000 nodes, 2 s per scenario (same harness, `VOO_FPS_CHROMIUM_ARGS`
selects the ANGLE flags):

| Scenario | Software (SwiftShader) | Hardware (ANGLE/D3D12, RTX 3090) |
| --- | --- | --- |
| pan | 21.6 FPS, p95 100 ms | 60 FPS, p95 16.8 ms |
| zoom | 40.3 FPS, p95 33.4 ms | 60 FPS, p95 16.7 ms |
| drag | 36.7 FPS, p95 33.4 ms | 60 FPS, p95 16.7 ms |

## Endpoint matrix (2026-12-10)

`wsm` is **WSM (Windows Subsystem for macOS)**, installed at
`C:\Users\umaxz\AppData\Local\Programs\WSM` (bin, runtime, ui, ...). It is
not in `PATH` for this session; it was identified from the running QEMU command
line, not guessed. It runs a macOS VM (`macOS-Tahoe-26.7.3`) with QEMU and
exposes SSH as `hostfwd=tcp:127.0.0.1:2222-:22` (Windows loopback only).

| Endpoint | open | save | export | import | IME | GPU FPS |
| --- | --- | --- | --- | --- | --- | --- |
| Windows native (portable Tauri app) | SKIP | SKIP | SKIP | SKIP | SKIP | SKIP |
| WSL desktop (AppImage) | PASS | PASS | PASS | PASS | SKIP | PASS |
| macOS VM (WSM/QEMU) | SKIP | SKIP | SKIP | SKIP | SKIP | SKIP |
| Windows Chrome web (`https://voo.run/editor/`) | PASS | SKIP | SKIP | SKIP | SKIP | SKIP |

- Windows native: the SSH session is session 0; WebView2 cannot create a window
  there and screen capture fails with an invalid handle. Needs `PsExec -i 1`
  or an interactive session.
- WSL: from the one-click acceptance (open, save, open document, unit tests),
  `video-file-import.e2e.mjs` (import), the 22-page export matrix, and the
  headed RTX 3090 FPS run (`VOO_FPS_HEADED=1`: pan/zoom/drag 59.38 FPS,
  p95 16.9 ms vs software 20.66/40.17/36.7). IME: the ibus/libpinyin
  environment works, app-level automation is not reliable.
- macOS VM: TCP 2222 is open from Windows and the SSH banner is
  `SSH-2.0-OpenSSH_10.5`, so the VM is running and reachable from the Windows
  side. No credentials (user/password or key) are available to this session,
  and the forward binds Windows loopback only, so WSL cannot reach it. The
  owner must provide SSH credentials (and optionally a port proxy for WSL).
- Windows Chrome web: headless Chrome loaded the page (title `VOO Create`,
  DOM 41,804 B, screenshot 1440x900, 71,456 colors, mean 0.116). The other
  columns need interactive automation, which this session does not provide.
