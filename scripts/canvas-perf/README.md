# Canvas performance and Figma-parity harnesses

Two scripts keep canvas work measurable instead of guessed:

```sh
# Frame benchmark at 400 / 1,000 / 5,000 layers (pan, zoom, marquee, drag,
# layer-tree scroll, undo/redo, selection). ~3 minutes.
node scripts/canvas-perf/bench.mjs --out=/tmp/before.json

# ... fix something ...

node scripts/canvas-perf/bench.mjs --baseline=/tmp/before.json --out=/tmp/after.json

# Profile one scenario: adds the top self-time functions and hot call paths.
node scripts/canvas-perf/bench.mjs --nodes=5000 --scenarios=zoom,drag --profile

# Deep zoom-out, where sub-pixel level of detail applies (see
# docs/performance/canvas-camera-lod.md).
node scripts/canvas-perf/bench.mjs --nodes=5000 --scenarios=pan,zoom --zoom-factor=0.02

# Hardware GPU (headless Chromium with --enable-gpu); the JSON records the
# WebGL renderer string so a software fallback is never mistaken for a GPU run.
node scripts/canvas-perf/bench.mjs --nodes=5000 --scenarios=pan,zoom --zoom-factor=0.02 --gpu

# Figma-alignment matrix: runs the real-browser suite behind each canvas action.
node scripts/canvas-perf/parity.mjs --json=docs/canvas-parity-matrix.json --markdown=docs/canvas-parity-matrix.md
```

## What the numbers mean

- Frame intervals come from `requestAnimationFrame` while each scenario drives
  the live engine every frame. `p50FrameMs`, `p95FrameMs` and `worstFrameMs`
  are the frame-time distribution; `fps` is frames over total time.
- `p50ActionMs` / `p95ActionMs` are the synchronous JS cost of one scenario
  step (one camera write, one preview update, one scroll, ...).
- `heapUsedMB` is the JS heap reported by the browser after the case;
  `cpuMs` is main-thread task time from the DevTools performance metrics.
- Runs use headless Chromium with software rendering and the Vite development
  build. Compare runs from the same machine; the absolute FPS is a lower bound
  for a GPU desktop, not a product claim.

## Adding a scenario

Scenarios live in `runScenario` inside `bench.mjs` and run in the page, so they
can call the same engine API a real gesture calls (`setViewport`,
`updateNodes({ preview: true })`, `selectExactly`, ...). Prefer driving the same
entry point the pointer handler uses; a scenario that bypasses it measures code
nobody runs.

## Parity rows

`parity.mjs` exports `PARITY_ROWS`: each row names a canvas action, the Figma
behaviour it should match and the `tests/e2e` suite that exercises it. Rows
without a suite are reported as unverified. A failing row is a measured gap,
not a skipped test: the suite output tail is kept in the matrix.
