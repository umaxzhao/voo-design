# GPUI window input replay

This report preserves the first patch's results. The [regression check](native-gpui-window-recheck.md) covers the revised cache, nonwrapping grid, additional samples and packaged-host test steps.

## Which editor runs

At `75c3d4a50eda12ce3e49ceae23791e5d0a254692`, `src-tauri/tauri.conf.json` invokes `scripts/build-native-editor.mjs`, bundles its release binary under `native-editor/` and creates a hidden `main` WebView. `src-tauri/src/main.rs` tries `launch_native_editor` by default on every desktop OS. `VOO_NATIVE_EDITOR` overrides binary discovery. A successful spawn keeps the WebView hidden and the host exits when the child exits. `VOO_LEGACY_EDITOR=1` or spawn failure shows the WebView (`dist` → `src/main.jsx` → `App.jsx` → `ImageEditor`). A child that fails to create a window after spawn does not trigger that fallback.

Both the packaged child and `--bench-window` create `EditorView` in `native/gpui-editor/src/main.rs`. The data below came from **standalone macOS GPUI windows**. Windows and Linux Tauri acceptance remains separate. Verify the installed host with the overrides unset, a visible child and the expected binary path in the process tree. On Linux check for a display backend first. At this baseline GPUI 0.2.2 disables default features and enables only `font-kit`. Without `x11` or `wayland` its `guess_compositor` selects Headless and `linux/headless/client.rs` rejects window creation. Record a launch failure separately from frame results.

For a diagnostic on a PC with a working display, run the bundled `voo-gpui-editor` (`.exe` on Windows) from a writable directory with `--bench-window nodes:5000 trace.json 200 --input`, repeating for 400 and 1000. Record `stage`, `scale`, `intervals`, `costs`, process peak working set and load. This isolates the child. Also exercise pan, wheel zoom and drag through the packaged host on each OS before drawing conclusions about Tauri.

## Replay and scope

`--input` calls the live scroll handler with pixel deltas and Ctrl+wheel, then mouse down, move and up on the synthetic fixture. The replay starts after the first render. Each of the three gesture phases spans 40 callbacks, with settling before and after. Forty columns at 40 px spacing wrap every 30 rows. Every fifth node is a unique text label with a 120 px box, interleaved with ellipses, paths and rectangles. Positions overlap and repeat above 1200 nodes. IDs are generated on open. Geometry, strings, document dimensions (1600×1200), camera deltas and window (1400×900) stay fixed.

`intervals[0]` covers startup. `intervals[i+1]` closes `costs[i]`. A gap includes scheduling, editor UI, input, paint and presentation pacing. It measures render callback spacing, without hardware input dispatch or a GPU presentation timestamp. `paint_us` includes `cull_us` and per-kind timers. `first_ms` starts before GPUI startup after synthetic file creation. `first_paint_us` covers the first canvas paint. Each process starts with fresh editor caches but system caches may be warm. The gesture phases follow warm-up, with new font sizes during zoom. CSV columns `painted_total` and per-kind means cover the whole run, repeated on each phase row. `skipped` sums per-frame flags in that phase.

The normal painter uses GPUI text and path primitives. `VOO_NATIVE_LAYERS` selects the macOS compositing overlay for masks and blends by default. `VOO_NATIVE_RASTER` controls the tile fallback. The synthetic documents used neither override and produced zero tile redraws. The export `TextMeasurer`, usvg tree parsing and CPU raster in [the headless baseline](native-gpui-baseline.md) are outside this path. A separate two-second `sample` at 1 ms intervals during the 5000-node baseline showed 953 samples under `CTLineCreateWithAttributedString` out of 1211 under canvas paint. Plain labels call GPUI `shape_line` directly. The editor's auxiliary shape cache reported zero hits and misses. Zoom changes the requested font size every frame. This change keeps shaping at the exact requested size.

## Reproduction

Use a disposable copy of the crate on macOS with Python 3.10+, Cargo 1.100 and a logged-in desktop. The first revision adds instrumentation to the baseline, the second adds production changes. Run from the repository root with both commits available.

```sh
set -e
scratch=$(mktemp -d)
for rev in c77d63b6a9cc3bc29a39841db9fcc639321d8e31 c7ddcb87e2be767ef152b52cc490f97ff1b2a273
do
  mkdir "$scratch/$rev"
  git archive "$rev" native/gpui-editor | tar -x -C "$scratch/$rev"
  crate="$scratch/$rev/native/gpui-editor"
  cargo build --manifest-path "$crate/Cargo.toml" --target-dir "$scratch/build" --locked --release -j 2
  cp "$scratch/build/release/voo-gpui-editor" "$scratch/$rev/editor"
done
cd native/gpui-editor
python3 bench_window.py "$scratch/c77d63b6a9cc3bc29a39841db9fcc639321d8e31/editor" "$scratch/c7ddcb87e2be767ef152b52cc490f97ff1b2a273/editor" > "$scratch/paired.csv"
cargo test --release --locked --offline -j 2 -- --test-threads=2
```

`target/{before-run,after-run}` holds JSON traces and `/usr/bin/time -l` logs. The replay uses existing environment settings, so leave `VOO_NATIVE_LAYERS`, `VOO_NATIVE_RASTER` and `VOO_BENCH_FONT` unset. The two test runs each passed 210 unit tests and 9 CLI tests. Regression coverage compares cached and freshly built GPUI paths, exercises screen changes and eviction, and checks culling across camera, clip and shadow edits.

## Results

[All 54 phase rows](native-gpui-window-input.csv) from 18 serial launches on an Apple M4 Pro, macOS arm64, release, 1180×858 stage at DPR 1. Order alternates per pair. Values are medians of three per-run p50/p95 pairs, before → after. Long gaps sum all 120 samples per gesture above 1000/30 ms. CSV also counts gaps above 1000/60 ms, a threshold sensitive to refresh jitter.

| Nodes | Gesture | Gap p50/p95 ms | Canvas paint p50/p95 ms | Long gaps | Cull p50 µs |
|---|---|---|---|---|---|
| 400 | pan | 16.67/18.63 → 16.67/18.16 | 0.690/0.779 → 0.682/0.725 | 0 → 0 | 17 → 11 |
| 400 | zoom | 16.67/19.68 → 16.67/19.43 | 7.980/14.286 → 8.266/16.707 | 2 → 2 | 29 → 14 |
| 400 | drag | 16.66/17.62 → 16.67/17.94 | 0.314/0.402 → 0.238/0.831 | 0 → 0 | 35 → 17 |
| 1000 | pan | 16.67/17.65 → 16.67/17.59 | 1.761/2.292 → 1.791/2.685 | 0 → 0 | 42 → 28 |
| 1000 | zoom | 24.89/44.97 → 19.54/31.75 | 21.505/42.115 → 17.082/28.522 | 27 → 19 | 76 → 36 |
| 1000 | drag | 16.68/19.12 → 16.67/18.03 | 0.543/1.014 → 0.326/0.442 | 0 → 0 | 86 → 42 |
| 5000 | pan | 19.64/36.34 → 16.67/17.37 | 15.885/27.374 → 11.046/12.285 | 12 → 6 | 222 → 137 |
| 5000 | zoom | 63.51/163.65 → 58.34/138.28 | 60.052/159.231 → 53.942/128.104 | 109 → 101 | 389 → 188 |
| 5000 | drag | 16.66/17.55 → 16.66/17.41 | 2.365/3.741 → 1.423/1.553 | 1 → 0 | 465 → 214 |

| Nodes | First callback ms | First paint ms | Peak RSS MiB | Mean ellipse ms/frame | Mean text ms/frame |
|---|---|---|---|---|---|
| 400 | 141.6 → 108.0 | 4.21 → 3.20 | 90.8 → 93.5 | 0.257 → 0.137 | 1.792 → 1.940 |
| 1000 | 126.6 → 159.6 | 6.72 → 11.91 | 102.4 → 106.8 | 0.535 → 0.354 | 4.464 → 3.373 |
| 5000 | 167.6 → 119.7 | 39.23 → 36.10 | 158.0 → 161.2 | 2.917 → 1.316 | 14.930 → 13.087 |

All nine pairs had identical per-frame skip counts and identical paint totals (50,272 / 115,441 / 553,350). Direct rendering uses ordered flags and defers margin evaluation until a box misses. Root layers bypass clip hashing, siblings share the parent clip per generation. Repeated unstroked ellipses reuse exact screen-space geometry up to 512 entries of at most 512×512 logical pixels each. Current paint colour, opacity and masks are applied on submission. The peak RSS increase includes the entire process. Unique positions during camera movement can miss the cache.

Concurrent acceptance work kept one-minute load averages at 30.96–36.00. The strongest repeatable 5000-node result is drag paint (2.558/2.322/2.365 → 1.543/1.423/1.345 ms p50), including less culling work. Drag handler p50 stayed near 1.4 ms. Pan paint regressed in pair one (12.800 → 16.274 ms), then improved in both remaining pairs. Small cases include worse zoom paint and drag tails at 400 and worse pan paint at 1000. CoreText still dominates zoom. Load and unchanged text costs vary enough that the full gap differences cannot be attributed to the patch. No pixel capture, PC host or GPU-present timing was measured here.
