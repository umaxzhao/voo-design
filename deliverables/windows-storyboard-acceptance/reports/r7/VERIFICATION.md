# r7 artifact verification

Verified in this package on 2026-12-09:

- `storyboard-agent.json` (snapshot) + `storyboard-agent.mp4` + `storyboard-agent.srt` pass
  `verify-acceptance-report.mjs --allow-structural-only`.
  - Model choices: `read -> trim -> transition -> subtitle -> export`.
  - MP4 SHA-256 matches the report: `7a933c31b1aa8286aa0d701bc7e43e4d84bd56e968078f08d4c082a3625d475b`.
  - SRT SHA-256 matches the report: `6ab8ef99a1bebaec800214bd323946525d4cc98ef98afd8fd90ef23be60a0e76`.
- `storyboard-agent.windows-final.json` records the later authoritative model run
  (`read -> trim -> transition -> subtitle -> caption -> export`), but its claimed MP4
  SHA-256 is `0aa8c0ca68a20f89b5cd5a26ad6afc5cb94f8a497414e29bf8efbe675998a317`.
  That MP4 is **not present** in this synced package; only the earlier snapshot MP4
  (`7a933c...`) is. The final report's `srtPath` also names the snapshot SRT, not
  `storyboard-agent.windows-final.srt`.

Conclusion: the real Qwen model run and the snapshot MP4/SRT are verified. The
final report's MP4/SRT pair is **not** artifact-verified here. Do not claim the
final report's artifacts were checked until the matching MP4 is synced.

No token or API key is recorded in these files.
