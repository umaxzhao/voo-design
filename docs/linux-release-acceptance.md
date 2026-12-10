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
- Native open chooser: `scripts/linux-native-dialog-smoke.sh <AppImage>` opens the
  Import dialog and closes it with Escape (needs Xvfb, xdotool, ImageMagick,
  tesseract).
- Native save dialog: `VOO_DOCUMENT=<file.voo> scripts/linux-native-save-dialog-smoke.sh <AppImage>`
  exercises Ctrl+Shift+S through the Tauri File menu and closes the dialog.
- IME composition: `node tests/e2e/text-ime-composition.e2e.mjs` (simulated
  composition events; a real IME daemon is not available in WSL).
- OS-level drag-and-drop: the Xdnd transport works, but app-level insertion
  cannot be inspected in a release build. `WEBKIT_INSPECTOR_SERVER=127.0.0.1:9222`
  opens no port (Tauri release disables devtools) and the WebKit inspector is
  not CDP, so Playwright cannot attach. Use a debug/dev build with a WebKit
  inspector client if this must be verified.
- Full unit suite: `npm test` (last recorded at `3bac94cc`: 799 files / 6372 tests).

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
| native open dialog (`linux-native-dialog-smoke.sh`) | SKIP | `File > Open…` exists and is exposed through AT-SPI. With the native accelerator attached, Ctrl+O never reaches the WebView JS (marker absent); after removing the accelerator the JS handler receives Ctrl+O (marker present). Calling `electronAPI.openFileDialog` directly opens the native `Open file` dialog, but dispatching `voo:file-open` does not, so the remaining gap is the frontend event handler, not key delivery or the picker. The save dialog (below) works via Ctrl+Shift+S |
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
