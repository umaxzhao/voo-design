# Native canvas regression check

## Original evidence

Re-reading the original 18 JSON traces and matching `intervals[1:]` to `costs` reproduced all 54 [original rows](native-gpui-window-input.csv) for paint p95 and counts above 1000/30 ms. Each p95 uses the 38th ordered observation of 40. Both flagged paint regressions occurred in **all three original pairs**.

| Case | Control p95 µs by run | First patch p95 µs by run |
|---|---|---|
| 400 zoom | 17467, 12167, 14286 | 17750, 12948, 16707 |
| 1000 pan | 1739, 2703, 2292 | 2551, 3201, 2685 |

5000 zoom exceeded 33.33 ms in 39+32+38 = 109 control intervals and 36+33+32 = 101 patched intervals. The old traces retained whole-process text and ellipse means only. Attribution of an individual old slow frame is impossible. The measurements below preserve the original failures and add a fresh three-way comparison.

## Method

The same Apple M4 Pro ran one release build or one standalone GPUI process at a time, with the Tauri entry points unchanged. Each of three rounds rotated the order of control, v1 and v2 for each document. Each replay used a 1400×900 window, 1180×858 stage at DPR 1, and the [same event sequence](native-gpui-window-input.md). The new 5000-node inventory grid has 125 rows of 40 items, alternating 6 px offsets, 1000 text labels and 5000 distinct origins. It grows to 1600×5000 so fit scale and visible counts differ from the original 1600×1200 wrapped fixture. Compare builds within a layout. Both layouts are synthetic. They cannot establish performance on all customer documents.

The [108 phase rows](native-gpui-window-recheck.csv) include fresh-process first callback, first paint, peak RSS, scheduling gaps, input, paint, culling, text and ellipse costs. `text95_us` and `ellipse95_us` are independent phase percentiles. `tail_*` components are from the exact frame at paint p95. Cache clear time is measured around `HashMap::clear` only. V1 clears inside ellipse paint. V2 clears at frame start inside total canvas paint. `hits` counts reused paths, `ellipses` counts submissions including bypass. All fixture ellipses are unstroked. `text_ms` and `ellipse_ms` retain their original whole-run meaning. The script validates the drag state and changing revisions and compares every cull count, total submitted nodes, stage and DPR across all three versions.

## Measurements

Each cell lists control / v1 / v2. Times are medians of three per-run percentiles. Long gaps count all 120 intervals over 1000/30 ms. Load averages at launch ranged from 17.22 to 21.36, lower than the original 30.96–36.00. These samples cannot be paired with the original runs.

| Nodes and phase | Paint p50 ms | Paint p95 ms | Gap p95 ms | Long gaps |
|---|---|---|---|---|
| 400 pan | 0.684 / 0.679 / 0.644 | 0.707 / 0.730 / 0.672 | 17.44 / 17.37 / 17.03 | 0 / 0 / 0 |
| 400 zoom | 7.124 / 7.134 / 7.131 | 12.324 / 12.165 / 11.923 | 16.69 / 17.34 / 17.38 | 0 / 0 / 0 |
| 400 drag | 0.307 / 0.204 / 0.203 | 0.403 / 0.289 / 0.304 | 17.67 / 17.67 / 17.66 | 0 / 0 / 0 |
| 1000 pan | 1.740 / 1.706 / 1.657 | 1.816 / 1.780 / 2.382 | 17.54 / 17.06 / 17.68 | 2 / 0 / 0 |
| 1000 zoom | 13.264 / 13.156 / 12.735 | 25.860 / 26.359 / 26.337 | 28.30 / 28.71 / 28.92 | 4 / 3 / 1 |
| 1000 drag | 0.504 / 0.320 / 0.315 | 0.590 / 0.413 / 0.419 | 17.67 / 17.64 / 17.67 | 0 / 0 / 0 |
| 5000 pan | 13.128 / 10.695 / 10.766 | 14.266 / 11.388 / 11.445 | 18.20 / 17.57 / 17.35 | 1 / 0 / 2 |
| 5000 zoom | 45.517 / 42.748 / 44.623 | 112.759 / 111.474 / 108.859 | 117.26 / 115.56 / 113.03 | 100 / 97 / 96 |
| 5000 drag | 2.155 / 1.320 / 1.354 | 2.351 / 1.508 / 1.477 | 17.66 / 17.67 / 17.61 | 0 / 0 / 0 |
| Unique 5000 pan | 13.417 / 13.442 / 13.151 | 13.766 / 14.312 / 13.607 | 17.20 / 18.31 / 17.16 | 0 / 0 / 1 |
| Unique 5000 zoom | 20.606 / 20.385 / 21.681 | 33.391 / 33.192 / 32.948 | 36.68 / 36.77 / 36.36 | 19 / 24 / 20 |
| Unique 5000 drag | 3.766 / 2.687 / 2.708 | 4.005 / 2.896 / 3.071 | 17.65 / 17.64 / 17.66 | 2 / 0 / 0 |

### What changed

- **Unique 5000 pan** reproduced a v1 paint p95 increase in all three rounds. V1 recorded zero hits on 40,000 ellipses per pan phase, cleared 78 times (2.361 ms total median) and spent 3.994 ms p95 painting ellipses. V2 checks for reuse during a frame starting with an empty cache. If none was observed, subsequent camera changes bypass the map until the camera stops. A full cache retains its first 512 entries. V2 cleared once (56 µs), ellipse p95 fell to 3.591 ms and total paint p95 improved in all three pairs against v1. One v2 round remained slower than control. Unique zoom dropped from 50 clears to zero but its paint p50 rose. Drag kept 13,728 hits out of 14,080. Median peak RSS was 334.8 / 334.1 / 333.3 MiB for this tall document and 156.3 / 160.0 / 157.9 MiB for wrapped 5000.
- **400 zoom** did not repeat the original three-pair pattern. V1 was faster than control twice and slower once. V2 had zero clears. At its paint p95, median text time was 11.354 ms, ellipse time 0.316 ms and culling 0.010 ms. The data cannot attribute the original multi-millisecond gap to cache clearing. The callback p95 remains higher than control.
- **1000 pan** had zero moving hits. V1 cleared 16 times (364 µs total) and v2 once (10 µs). Culling p95 was 48 / 29 / 32 µs. V2 paint p95 was still higher in this comparison. Its three values were 2.382, 1.762 and 3.198 ms against 4.398, 1.773 and 1.816 ms. Both text and ellipse p95 varied even with no moving insertions. A separate [six-round check](native-gpui-pan-check.csv) at load 18.11–26.10 reproduced v1 slower than control six times. V2 beat v1 in five pairs and control in four. Median paint p50 was 1.715 / 1.730 / 1.660 ms and p95 was 1.805 / 2.426 / 1.950 ms. V2 remains about 8% above the control p95. Median callback p95 was 17.660 / 17.666 / 17.663 ms. V1 → v2 total clearing fell from 389 to 7 µs per phase, ellipse p95 from 1101 to 736 µs and text p95 from 536 to 447 µs. The code eliminates wasted cache operations. The concurrent variation in unchanged text work and only six rounds leave the residual paint regression unresolved.
- **Wrapped 5000 zoom remains slow**. Median v2 text time on the paint p95 frame was 100.351 ms, ellipse time 2.715 ms, culling 0.144 ms and clearing 0.010 ms. V2 cleared 40 times per zoom phase with 15,539 hits in 20,411 submissions. The same strategy increases clear frequency for repeated shapes, including wrapped pan (20 → 40 clears, 516 → 681 µs total). The wrapped layout overstates moving reuse. No change to shaping, font size, clipping semantics or visible detail was used to improve the result. The counts above cannot establish a release frame-rate improvement.

## Reproduce the component experiment

Control uses `c77d63b6a` (the original replay on `75c3d4a50`) plus only the common instrumentation from `3108750af`. V1 is the original PR paint with counters at `df3b9560f`. V2 is `33adcbae63dcdbdf44bcc72fbfab69c2c312ec6d`. The fixture writer and grid checks landed separately at `83d0f7fb7`. Two consecutive runs each passed 213 unit and 10 CLI tests, including sibling clip reuse across reordering, editing, reparenting, undo, redo and scale changes, cache admission and fixture validation. Run from the repository root on macOS with Cargo 1.100, Python 3.10+, a desktop and no renderer or font overrides. The temporary trees share a serial build directory. No system configuration changes are needed.

```sh
set -e
scratch=$(mktemp -d)
for pair in control:c77d63b6a v1:df3b9560f v2:33adcbae6
do
  label=${pair%:*}
  rev=${pair#*:}
  mkdir "$scratch/$label"
  git archive "$rev" native/gpui-editor | tar -x -C "$scratch/$label"
  if [ "$label" = control ]; then
    git diff d0ee482c3 3108750af -- native/gpui-editor | (cd "$scratch/control" && patch -p1)
  fi
  cargo build --locked --release -j 1 --target-dir "$scratch/build" --manifest-path "$scratch/$label/native/gpui-editor/Cargo.toml"
  cp "$scratch/build/release/voo-gpui-editor" "$scratch/$label/editor"
done
cd native/gpui-editor
python3 bench_window.py --diagnose "$scratch/control/editor" "$scratch/v1/editor" "$scratch/v2/editor" > "$scratch/recheck.csv"
python3 bench_window.py --pan-check "$scratch/control/editor" "$scratch/v1/editor" "$scratch/v2/editor" > "$scratch/pan.csv"
for pass in 1 2; do cargo test --release --locked --offline -j 1 -- --test-threads=1; done
```

## Normal Windows and Linux package acceptance for the PC team

1. Prepare the four input documents once with the updated component's `voo-gpui-editor --bench-fixtures <new-directory>` on a development machine. Copy identical files to both systems, recording hashes. The switch refuses an existing output directory. Use fresh working copies on every run to avoid draft recovery.
2. Install each normal Tauri package under test. Record build SHA, OS, GPU and driver, desktop session, display scaling and refresh, available memory and background load. Leave `VOO_NATIVE_EDITOR`, `VOO_LEGACY_EDITOR`, `VOO_NATIVE_RASTER` and `VOO_NATIVE_LAYERS` unset. Open the `.voo` by file association or pass its absolute path to the installed **Tauri host**. Verify the host launches the bundled editor and a visible canvas. Record a startup failure, fallback WebView or child exit separately. A missing Linux display backend blocks the window test. Do not override the entry point.
3. Resize the editor to 1400×900 logical pixels and record actual stage and scale. Starting at fit, warm up, pan back and forth with the trackpad, Ctrl+wheel around the rectangle in column 14 of row 6, then drag that rectangle back and forth and release. Use the same physical inputs and distance on each build. Verify the label text, overlap, selection, undo and redo. On a nested clipped frame also reorder siblings, resize the frame, move a child to another frame and undo. Check for stale clipping or missing art after each action.
4. Capture displayed-frame intervals with the PC team's platform tracing tools, plus peak process working set/RSS and cold startup. Repeat at least three times in alternating order. Report p50/p95, total samples and counts above 16.67/33.33 ms by gesture and OS. Keep these separate from the synthetic callback gaps. Neither packaged client was run in this macOS component check.
