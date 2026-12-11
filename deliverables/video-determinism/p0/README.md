# P0 long-form diagnostic (6 shots, 1280x720, 24 fps)

This is diagnostic evidence, not a bit-exact product artifact.

- Real motion clips: 6, with 5 dissolves, Chinese captions, per-shot volume,
  mute, fade-in/out, trim, reorder and ripple delete.
- Assembled length: 210 frames / 7.9147 s.
- Two exports had identical pre-encode canvas frame hashes (210/210) and
  identical decoded audio, but different encoded MP4 bytes and slightly
  different decoded video pixels.
- H.264 WebCodecs encoding was nondeterministic at 1280x720/60 frames for every
  tested profile/option. VP9, VP8 and AV1 encoders were deterministic in
  isolation. A full VP9 assembly still differed, so a fine-grained capture
  difference remains.
- Mitigation applied separately: wait for one presented video frame
  (`requestVideoFrameCallback`) after `seeked` before drawing (PR #155).
- The 6-shot run stopped at the bit-exact assertion, so its later failure and
  cancel assertions were not certified by this run. The shorter committed
  long-form run certified cancel/resume and undo.

`p0-log.json` is the exact returned diagnostic object; `p0.srt` is the
corresponding subtitle timeline. The experimental MP4s stayed in
`/tmp/voo-p0` and are not committed because they used an unexposed codec option.
