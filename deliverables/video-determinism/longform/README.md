# Long-form Storyboard determinism

Source revision: the integration tip used by the e2e worktree (macOS, VOO editor fixture).

Composition: 3 real motion clips, 2 dissolves (0.2s / 0.15s), 3 Chinese captions,
per-shot volume, mute, fade-in/out, then a ripple edit and undo.

## Results

- Two full exports: identical MP4 SHA-256
  `bffcd762c5fee176c9f56a1d3843a63e48042b303d64c3f52bb0e77d45d88d92`.
- 17 frames, 1.4167 s; frame samples and decoded AAC samples identical between runs.
- No black frame at either dissolve midpoint.
- 3 SRT cues, no duplicate cue text.
- Ripple delete: 12 frames, 1.0 s; the deleted shot leaves the SRT.
- Undo: export hash returns to the identical baseline.
- Interrupted export: cache kept the completed A/B segments, resumed only C, and the final hash matched the baseline.
- Decoded audio 1.4933 s vs 1.4167 s video; AAC/container padding within the 0.2 s check.
- Residual: decoded AAC peak 1.0019, a 0.19% codec overshoot rather than a mix clip.

| File | SHA-256 |
|---|---|
| `longform-baseline.mp4` | `bffcd762…d88d92` |
| `longform-edited.mp4` | `cf40fba1…5fa29a` |
| `longform.srt` | `8b844dff…5769c24` |

`longform.e2e.mjs` is the exact browser script used; it expects the repo's
`withEditorBrowser` fixture and writes evidence to `/tmp/voo-longform/`.
