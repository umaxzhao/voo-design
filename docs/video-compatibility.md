# Video source compatibility

Measured on Windows 11 (`Umax`) with headless Chromium against the VOO dev
server. Sources were generated with ffmpeg on macOS and served over LAN HTTP
with `Range` support. Each shot used a 0.6s window at 10fps, 320×180.

## Containers and codecs

| Source | Load | Export | Notes |
| --- | --- | --- | --- |
| MP4 H.264 | yes | 6 frames / 0.6s | normal |
| MP4 HEVC | yes | 6 frames / 0.6s | `videoWidth/Height` stayed 0×0; canvas pixel was transparent |
| WebM VP8 | yes | 6 frames / 0.6s | normal |
| WebM VP9 | yes | 6 frames / 0.6s | normal |
| MOV | yes | 6 frames / 0.6s | normal |
| Long GOP | yes | 6 frames / 0.6s | seek offsets measured separately |
| VFR | yes | 6 frames / 0.6s | duration correct at 10fps |
| 29.97fps | yes | 6 frames / 0.6s | duration correct |
| 25fps | yes | 6 frames / 0.6s | duration correct |

Audio duration for every source above: 0.6187s for 0.6s video (AAC padding).

## Edge cases

| Source | Load | Export | Behaviour |
| --- | --- | --- | --- |
| Audio-only `.m4a` | yes, duration 4s | 6 frames / 0.6s | `videoWidth/Height` 0×0, mid-frame pixels all transparent |
| Truncated MP4 | no | not attempted | `LOAD_FAILED` |
| 4K H.264 (3840×2160) | yes | 6 frames / 0.6s, full frame lit | 678ms for the 6-frame shot |
| Rotated MP4 | yes | 6 frames / 0.6s, full frame lit | `videoWidth/Height` reported 320×180; at the same source/export time the row samples match within compression noise (means 121,122,126 vs 121,124,126), so orientation is preserved |

The audio-only and HEVC cases have no video pixels. The taskbar guard added in
`133a3ba7` rejects a shot whose video reports 0×0 and shows:
“This video codec cannot render pixels here. Convert it to H.264 or VP9 first.”
The HEVC message and the audio-only `.m4a` message were both exercised and
closed in the real export flow on the dev-server candidate. The audio-only
message is the same 0×0 guard text.

Branch `umaxzhao/hevc-ui-guard` (head `2d23c5e4`) is pushed and has an open PR
(#164); it is not merged or released.

## Known limits

- `requestVideoFrameCallback().mediaTime` was stale (0) in the headless page;
  frame accuracy is measured with pixel-coded frame numbers instead.
- HEVC metadata is 0×0 even at `readyState 4` and after playback.
- Rotation metadata was not reflected in `videoWidth`; orientation needs a
  visual check.
- VFR audio was not compared sample-by-sample in this batch.
- VP9 alpha WebM: the source canvas keeps left opaque red and right alpha 0.
  The exported MP4 has no alpha channel, so the transparent side composites to
  opaque black; that is expected, not an alpha loss in the source decode.

## Timeline length and mixed sources

| Run | Result |
| --- | --- |
| Mixed 24fps H.264 + 60fps VP9 WebM + 25fps H.264, 2s each, two 0.2s dissolves | 68 frames / 5.6667s (expected 5.6s; 0.0667s frame rounding), exported in 3.3s at 480×270, order preserved by the plan |
| 60s source, 30s export at 10fps, 320×180 | 300 frames / 30s in 44.3s, 40.15MB peak heap, 0 long tasks, decoded audio 30.016s (16ms AAC padding) |

The mixed-source run was video-only, so its `audioDuration` was null; the 30s
run includes audio and stays within 16ms of the video duration. No cumulative
drift was observed.

## Higher load and export entry points

- 1080p, 10 shots, 24fps: 245 frames / 10.208s, 18.64s wall time, 37.8MB
  peak heap, **0 dropped frames** (245 expected), one 96ms long task.
  Phase totals: seek 16.87s (90%), draw 1.34s, VideoFrame 94ms, encode 12ms.
- Double-clicking Export dispatches two calls in the same tick. Only **one**
  download was produced (`EffectsAudit.mp4`), the dialog closed, and it reopened
  normally. No duplicate file write and no stuck busy state.
- Pure-audio behavior is consistent with the 0×0 guard: the real UI shows the
  unsupported-codec message for an audio-only `.m4a`, while a board with no
  visual shots rejects programmatically as `STORYBOARD_NO_VISUAL`.

## Export quality and multi-track audio

- The video encoder bitrate is derived from resolution and frame rate
  (`sceneVideoBitrate`). The export dialog's quality value is not wired into
  the video encoder, so there is no bitrate/quality preset matrix to report.
- Codec comparison, 640×360, 24fps, 2s, same frames:

| Codec | Bytes | Avg PSNR vs source |
| --- | ---: | ---: |
| H.264 (avc) | 359,188 | 37.07 dB |
| VP9 | 563,789 | 37.71 dB |

- Quality now maps to explicit bitrate multipliers: low (≤0.6) 0.5×, medium
  (≤0.85) 1×, high (>0.85) 1.5×. At 1920×1080, 24fps, 2s:

| Quality | Bytes | Avg PSNR vs source |
| ---: | ---: | ---: |
| 0.5 | 748,194 | 23.54 dB |
| 0.75 | 1,473,844 | 23.60 dB |
| 0.92 | 2,141,247 | 23.61 dB |

Higher quality roughly doubles the file per step but adds only ~0.07 dB PSNR
on this fixture; the size/quality trade-off is steep.

- VP9 is larger here but slightly closer to the source. H.264 remains the
  compatible default.
- Multi-track audio (MP4 with a 440Hz and an 880Hz track): the decoded source
  and the exported mix both measure 880 crossings/s, i.e. the first track
  (440Hz) is kept and the second is dropped. No error is raised. This is a
  structural limit: the mix creates one media element per layer and a media
  element exposes only its first audio track.
- The tested Chromium/WebView2 reports `video.audioTracks === undefined`, so a
  track selector cannot be built on the media element. No MP4 demuxer
  dependency is present; selecting track 2 would need one plus `AudioDecoder`.

## Resume equivalence

IndexedDB keeps completed encoded segments; a resumed export reads the
manifest and skips them. Two runs, each with two scenarios, used a real
multi-track shot and mixed its second (880Hz) audio track:

- Baseline and resumed exports: 20 frames each.
- Decoded frame mean absolute difference: 0; maximum pixel difference: 0.
- Decoded audio sample maximum difference: 0; both 100,310 samples.
- Both mixes measured 1760 zero crossings/s, i.e. 880Hz.
- Draw counts: shot 1 stayed at 10 across resume; shot 2 went 1 -> 11.
- MP4 byte hashes can still differ because of H.264 encoder
  non-determinism, so acceptance uses decoded frames and audio, not the hash.

The full GUI export could not be automated because the welcome document open
path is unstable. `tests/e2e/resume-export.e2e.mjs` drives the same
cancel → export sequence through the assembly in a real browser and asserts the
cache reuse and decoded equivalence above.

Export progress is now a one-way ratchet (`clampExportProgress`): late or
repeated events cannot rewind the percentage. Cancelling aborts the attempt,
clears busy/progress, closes the dialog and produces no file; the durable
segment cache remains for the next export.

## Desktop workspace-driver limit

The stale-recent pruning flow was verified twice on the Web IDB driver with a
real deleted workspace file (`tests/e2e/welcome-recent-prune.e2e.mjs`):
the deleted card disappeared and an unrelated recent card survived.

The same flow on the desktop filesystem driver passed twice on 2026-12-10
using the Tauri candidate launched in Session 1 with PsExec (CDP 9230,
`window.vooDesktop.workspace` present). In each of two rounds: the deleted
card disappeared, the unrelated recent card survived, and the recent record
was removed.

## Disk-full export evidence

A 4 MB disk image (`hdiutil`, MS-DOS) was mounted and filled to simulate a full
volume. Two runs of `writeExportWithCleanup` writing a 5 MB payload to it
returned `{ code: "EXPORT_WRITE_FAILED", cause: "ENOSPC", cleaned: true }`.

The complete export-dialog UI path was not executed: macOS has no tmpfs, the
browser build downloads instead of writing through the desktop bridge, and the
native save dialog cannot be driven to the mounted volume in this harness.
