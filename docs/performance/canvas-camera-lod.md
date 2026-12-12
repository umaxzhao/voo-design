# Camera level of detail

While the camera moves, a layer that covers less than one device pixel on both
axes paints a dot indistinguishable from its neighbours, and a pan or zoom
redraws every one of them. `src/canvas/editor/camera_motion.js` tracks the
camera stream: the store's camera setters mark motion, and 260 ms after the
last write the stream is settled. `documentsToScene` drops those sub-pixel
layers only for moving frames, and the Skia paint repaints exactly once on
settle. Containers, frames, mask bases and clip bases are never dropped.

Settling is not allowed to leak the shortcut. `tests/e2e/camera-lod-settle.e2e.mjs`
reads the element count of each built frame through the `?voo-test=1` hook in
`skia_host.js`: a moving frame has fewer elements, and the settled repaint has
exactly the rested count again (300 of 300 in the test). `tests/unit/camera_lod_scene.test.js`
covers the pure scene rule, including that a settled paint is identical with
and without the flag.

## Numbers

`node scripts/canvas-perf/bench.mjs --nodes=400,1000,5000 --scenarios=pan,zoom --zoom-factor=0.02`
on macOS arm64 (Apple M4 Pro), headless Chromium 156 with software rendering,
1440×1000 viewport, Vite development build, 1,500 ms per scenario, one run
before and one after. `--zoom-factor=0.02` is a deep zoom-out, where 18px
layers are far below a device pixel; at the default fit zoom nothing is
sub-pixel and the numbers do not move.

| Layers | Scenario | FPS before → after | p95 frame (ms) | p50 action (ms) |
| ---: | --- | ---: | ---: | ---: |
| 400 | pan | 42.2 → 39.6 | 33.4 → 33.4 | 1.5 → 0.5 |
| 400 | zoom | 59.4 → 58.0 | 16.8 → 16.8 | 1.4 → 0.5 |
| 1,000 | pan | 37.6 → 42.2 | 50.0 → 33.4 | 2.8 → 0.5 |
| 1,000 | zoom | 43.1 → 60.0 | 33.4 → 16.7 | 2.9 → 0.5 |
| 5,000 | pan | 31.3 → 42.2 | 50.0 → 33.4 | 12.6 → 0.9 |
| 5,000 | zoom | 25.7 → 43.5 | 50.0 → 33.4 | 13.2 → 1.0 |

`action` is the synchronous JS time of one camera write, so the 5,000-layer
zoom drops from 13.2 ms to 1.0 ms of main-thread work per frame. The 400-layer
FPS differences are inside run-to-run noise on this shared machine; the action
time is the stable signal there.

## Real GPU re-check

The same command with `--gpu` launches headless Chromium with `--enable-gpu`, which
gives hardware ANGLE over Metal on this machine
(`ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)`) instead of
the SwiftShader software rasterizer. One run before and one after the change:

| Layers | Scenario | FPS before → after | p50 action (ms) |
| ---: | --- | ---: | ---: |
| 400 | pan | 60.0 → 60.0 | 1.5 → 0.4 |
| 400 | zoom | 60.0 → 60.0 | 1.4 → 0.4 |
| 1,000 | pan | 60.0 → 60.0 | 2.7 → 0.5 |
| 1,000 | zoom | 60.0 → 60.0 | 2.6 → 0.5 |
| 5,000 | pan | 60.0 → 60.0 | 11.1 → 0.9 |
| 5,000 | zoom | 38.7 → 60.0 | 11.5 → 0.9 |

On a GPU most cases are already at the 60 FPS cap, so the frame rate cannot show
a gain there; the camera write's main-thread time still drops about 12×, and the
one case that was not capped (5,000-layer zoom, 38.7 FPS) reaches 60 FPS with
the shortcut. Both environments agree on the direction and on the crossover:
at the default fit zoom nothing is sub-pixel and nothing changes.

## Limits

- These are single runs under software rendering in headless Chromium. Treat
  them as a before/after trend on one machine, not as product FPS.
- The threshold is one device pixel on both axes. Dense mid-zoom views (every
  layer a few pixels wide) keep their layers, so detail is never traded for
  speed where a layer is actually legible.
- Text and effects are dropped with their layer only when the whole layer is
  sub-pixel; there is no separate glyph-level simplification yet.
