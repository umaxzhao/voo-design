# Video determinism evidence

Source revision: `06f64ec3` (worktree), macOS, VOO editor fixture.

Run in a repo checkout with the editor browser fixture:

```sh
node deliverables/video-determinism/determinism.e2e.mjs
```

## Result

- Same Storyboard exported twice: identical MP4 SHA-256
  `3ba972b392194eb2257e5ae68530d00c3552da1737da2b1af607fb33626f7222`.
- Both exports: 10 frames, 1.0 s, same decoded video samples and same AAC mix.
- Trim + ripple delete: 5 frames, 0.5 s; the SRT drops the deleted shot.
- Undo: exported SHA-256 returns to the identical original hash.
- Decoded audio length 1.0667 s vs 1.0 s video (container/AAC padding within the 0.15 s check).

| File | Meaning | SHA-256 |
|---|---|---|
| `first.mp4` | first export | `3ba972b3…26f7222` |
| `second.mp4` | repeat export | `3ba972b3…26f7222` |
| `edited.mp4` | trim + ripple delete | `509aaedf…4043a6` |
| `third.mp4` | undo | `3ba972b3…26f7222` |

The `.e2e.mjs` file is the exact browser script used; it expects the repo's
`withEditorBrowser` fixture and writes the four MP4s to
`/tmp/voo-video-determinism/`.
