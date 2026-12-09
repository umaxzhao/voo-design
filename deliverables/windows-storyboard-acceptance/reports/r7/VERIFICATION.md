# r7 artifact verification

Verified in this package on 2026-12-09 against the authoritative final report:

- `storyboard-agent.json` is byte-identical to `storyboard-agent.windows-final.json`
  (SHA-256 `f54fbcf7733ef5b8c22ce45e399a8c4b121c596ffb370ae4c431cf0fa11ccdb5`).
- MP4: 113 frames, 3.7667 s, SHA-256
  `0aa8c0ca68a20f89b5cd5a26ad6afc5cb94f8a497414e29bf8efbe675998a317`,
  matching the report.
- SRT: one Chinese cue (`这里是中文字幕`, `00:00:02,267 --> 00:00:03,767`),
  SHA-256 `a26f96338212f8cdb08180874731d4a8818f0f22b0fcf32838e7bb82243e0a5f`,
  matching the report.
- Model choices: `read -> trim -> transition -> subtitle -> caption -> export`.
- `package-check.mjs --report reports/r7/storyboard-agent.json --allow-structural-only`
  and `accept:state` pass.

The earlier 120-frame/4 s snapshot has been replaced by this final evidence.

No token or API key is recorded in these files.
