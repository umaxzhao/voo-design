# Windows video contention acceptance

Run on the Windows machine with the r7 build, the local Qwen engine and a
Storyboard that has real shot clips. This session is macOS and cannot execute
these steps.

## Scenarios

Measure each for 60 seconds, three times, with the editor visible:

1. Idle canvas.
2. Storyboard playback only.
3. Video export only.
4. Local AI generation only.
5. Playback + export + local AI together.

## Measurements

In the editor page, record:

```js
const frames = [];
let last = performance.now();
const tick = (now) => { frames.push(now - last); last = now; requestAnimationFrame(tick); };
requestAnimationFrame(tick);
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) window.__longTasks = [...(window.__longTasks ?? []), entry.duration];
}).observe({ type: "longtask", buffered: true });
```

After each scenario report:

- rAF FPS and p95/p99 frame interval.
- Long-task count, total blocking time, p95 and maximum long task.
- Export frames/sec and total export time.
- Local-engine job state from `/jobs` (queued / processing), and whether a
  second heavy job waited (GPU serial lease).
- `VideoEncoder.encodeQueueSize` samples from the export progress detail
  (backpressure stays bounded).
- Encoded-shot cache size and reuse count on the second export.
- Final MP4 SHA-256 and SRT text; they must match the baseline for the same
  Storyboard state.

## Checks

- **WebCodecs worker**: record whether `VideoEncoder` work appears on the
  renderer main thread in the trace. A main-thread encoder is a known risk, not
  a pass.
- **Background pause**: hide the window during export. The export must pause
  and resume without changing frame count or output hash.
- **Backpressure**: encode queue stays bounded; no unbounded memory growth.
- **Cache**: a repeated export of the same state reuses encoded shots and does
  not change the output hash.
- **GPU serial lease**: while a local image/video job runs, a second heavy job
  must stay queued; a chat job must not run concurrently with them.
- **Determinism**: the MP4 hash may differ only if the H.264 encoder is
  nondeterministic at that resolution; record it explicitly. Never relax the
  frame count, duration, order, SRT or decoded-audio checks.

## Pass thresholds

- No main-thread long task above 1 second.
- Combined-scenario p95 frame interval below 50 ms (about 20 FPS) on the
  reference Windows machine.
- Export completes within 2x the export-only duration.
- No unbounded encode queue or cache growth.
- Background pause and resume preserve the final output hash.
- GPU lease serializes heavy local jobs.

## Failures

Capture the Chrome trace, encode-queue samples, `/jobs` state and MP4/SRT
hashes. Fix the real contention (yield, backpressure, pause, cache or lease)
and rerun. Do not mark the scenario passed from a short fixture or a different
platform.

## Current code mitigation

- `storyboard_assembly.js` yields to the main thread every four encoded frames
  and pauses while the document is hidden, so an export no longer monopolises
  the renderer or competes with foreground work.
- Backpressure already waits when `encodeQueueSize > 8`.
- Encoded-shot and audio caches remain in place for interrupted/retried
  exports.
