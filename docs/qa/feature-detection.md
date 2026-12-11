# Optional browser API feature detection

The editor targets browsers with very different levels of platform API
support. This record lists the optional APIs it touches, their availability
in the three Playwright engines, and the fallback or error each one has.
Availability is produced by `tests/e2e/feature-detection.e2e.mjs`
(`node tests/e2e/feature-detection.e2e.mjs`), which probes inside the real
editor page; the fallback column comes from the source audit below.

Playwright 1.64.1 on macOS (arm64), headless, 1440x900:

| API | Chromium | WebKit | Firefox |
| --- | --- | --- | --- |
| File System Access (`showOpenFilePicker` / `showSaveFilePicker` / `showDirectoryPicker`) | yes/yes/yes | no/no/no | no/no/no |
| OPFS (`navigator.storage.getDirectory`) | yes | yes | yes |
| `SharedArrayBuffer` | no (not cross-origin isolated) | no (not cross-origin isolated) | no (not cross-origin isolated) |
| `OffscreenCanvas` | yes | yes | yes |
| OffscreenCanvas fallback (simulated absence) | HTMLCanvasElement | HTMLCanvasElement | HTMLCanvasElement |
| WebGL2 / WebGL1 | yes/yes | yes/yes | yes/yes |
| WebCodecs `VideoEncoder` / `VideoDecoder` / `AudioEncoder` | yes/yes/yes | yes/yes/yes | yes/yes/yes |
| `createImageBitmap` | yes | yes | yes |
| `createImageBitmap` resize options | yes | yes | yes |

## Usage and fallback audit

| API | Where used | If unavailable |
| --- | --- | --- |
| File System Access | `pick-project-source.js`, `project_io.js`, `web_fsa_driver.js`, `fsa-handle-store.js` | Import falls back to `<input type=file>` (proven by the WebKit/Firefox rows of `browser-compat.md`); save falls back to an anchor download; folder mount reports `File System Access API unsupported`. |
| OPFS | not used by the editor | Not applicable; no call exists. |
| `SharedArrayBuffer` | not used by the editor | Not applicable; it is unavailable without COOP/COEP in every engine here, and nothing requires it. |
| `OffscreenCanvas` | Layer/thumbnail/mask/image helpers and two presentation workers | Most sites guard with `typeof OffscreenCanvas`; workers are only started when it exists. Two pixel-selection modules were unguarded and now share `createCanvas()` from `upscale-canvas.js`, which falls back to `HTMLCanvasElement` (verified by the simulated-absence probe). |
| WebGL2 | Main canvas renderer, adjustments, mesh warp, 3D preview, interaction backdrop | Falls back to WebGL1 where supported (`interaction_backdrop`, `local_engine_contract`) or to CPU/Canvas2D (`gl_adjustments_pipeline` returns null to `cpu_adjustments_runner`, mesh warp catches and uses 2D, GLB preview has a 2D renderer). |
| WebCodecs | Storyboard film, motion video export | Formats are only offered when `sceneVideoFormatSupported()` accepts them; `exportDeterministicVideo` returns null to keep the MediaRecorder path, and a hard failure surfaces as the translated `editor.motion.exportFailed` / export error. |
| `createImageBitmap` | Bitmap cache, thumbnails, PDF/matting/selection helpers, clipboard | Callers guard (`bitmap_cache` uses `decodeBlob`, `bitmap_pixels` uses `Image`, `environment_image` and clipboard return null). The editor never passes options, so resize-option support is informative only. |

## Fixed gaps

- `src/canvas/editor/pixel_selection_wand.js` and
  `src/canvas/editor/pixel_selection_contour.js` constructed
  `new OffscreenCanvas(...)` directly. They now use the shared
  `createCanvas()` helper, which returns an `HTMLCanvasElement` when
  OffscreenCanvas is missing and throws the readable `canvasUnsupported`
  error when no canvas exists at all.

## Limits

The probe runs headless Playwright browser builds, not real Safari, Firefox or
the native Electron/Tauri hosts, and it records availability rather than
exercising every fallback branch. Behavioural coverage of the File System
Access fallback comes from the import/export steps in
[browser-compat.md](browser-compat.md); the other rows are source-audited and
unit-tested where a fallback exists.

## Forced-absence matrix

`tests/e2e/fallback-matrix.e2e.mjs` goes beyond availability probing: an init
script removes one API before the app loads (and the test asserts the removal
really took effect), then the fixture opens a document, draws a rectangle and
exports a PNG. The WebCodecs scenario also adds an audible audio layer and
checks that video/audio export rejects with a readable `Error`
(`EXPORT_FORMAT_UNSUPPORTED`) instead of crashing; the File System Access
scenario imports a FIG fixture through the file-input fallback after the
download fallback export.

| Scenario | Chromium | WebKit | Firefox |
| --- | --- | --- | --- |
| `OffscreenCanvas` absent | pass | pass | pass |
| WebGL2 absent | pass | pass | pass |
| WebCodecs absent | pass (audio error readable) | pass (audio error readable) | pass (audio error readable) |
| `createImageBitmap` absent | pass | pass | pass |
| File System Access absent | pass (import + save fallback) | pass (import + save fallback) | pass (import + save fallback) |

Every row also asserts open, draw and PNG export. Two consecutive runs
produced the same result (15 scenario/browser rows), and no crash was found,
so the only code change needed was the OffscreenCanvas guard fix above.
