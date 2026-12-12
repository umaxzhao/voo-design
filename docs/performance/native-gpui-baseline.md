# Native GPUI editor baseline

For live pan, wheel zoom and drag measurements see [GPUI window input replay](native-gpui-window-input.md).

Environment: macOS arm64, Apple M4 Pro, rustc/cargo 1.100.0, release build
(`cargo build --release`) of `native/gpui-editor` on branch
`milestone/canvas-frame-cache`, based on `release/consolidate-3` (`7e46124e3`).

The numbers come from the headless CLI benchmark that already ships with the
binary, so this is a baseline of the document pipeline, not a frame-rate claim:

```sh
cd native/gpui-editor && cargo build --release
./target/release/voo-gpui-editor --bench nodes:5000 1 5
./target/release/voo-gpui-editor --bench ../../docs/examples/pulse-dashboard.voo 1 5
```

`nodes:N` builds a synthetic 1600×1200 document (one text node per five layers,
the rest rectangles, ellipses and triangle paths); a `.voo` path opens a real
document. `1 5` is scale 1 and five repeats, and the reported value is the
median except where noted.

## Synthetic documents

| Phase (ms) | 400 nodes (80 text) | 1,000 (200) | 5,000 (1,000) |
| --- | ---: | ---: | ---: |
| open / build document | 2.46 | 0.49 | 2.24 |
| reflow | 0.09 | 0.003 | 0.01 |
| instance expansion, cold / warm | 1.46 / 0.05 | 0.58 / 0.12 | 2.63 / 0.69 |
| font database (TextMeasurer) | 171.6 | 8.3 | 7.0 |
| text shaping, cold / warm | 3.71 / 1.62 | 4.13 / 4.06 | 24.4 / 23.7 |
| SVG generation | 3.65 | 8.85 | 51.0 |
| usvg font database reuse | 0.07 | 0.07 | 0.09 |
| usvg tree parse | 2.33 | 5.85 | 31.8 |
| CPU raster (median) | 4.05 (4.21) | 10.34 (10.54) | 54.7 (55.9) |
| PNG encode | 2.09 | 2.66 | 3.19 |
| PNG bytes | 335 KB | 780 KB | 1,031 KB |

## Real documents

| Phase (ms) | `pulse-dashboard.voo` (75 nodes, 40 text, 1 asset) | `form-poster.voo` (14 nodes, 7 text, 1 asset) |
| --- | ---: | ---: |
| open | 4.83 | 0.91 |
| instance expansion, cold / warm | 0.64 / 0.18 | 0.10 / 0.03 |
| font database | 33.4 | 10.2 |
| text shaping, cold / warm | 4.25 / 0.89 | 0.34 / 0.24 |
| SVG generation | 3.38 | 0.61 |
| usvg tree parse | 2.27 | 0.67 |
| CPU raster (median) | 12.3 (14.4) | 9.7 (10.7) |
| PNG encode | 1.33 | 1.22 |

## Reading

- At 5,000 nodes the export path spends about 51 ms on SVG generation, 32 ms in
  usvg's tree parse, 55 ms on CPU rasterization and 24 ms shaping text, so
  roughly 165 ms end to end. Raster and SVG serialization dominate; the
  document model itself (open, reflow, expansion) stays under 3 ms.
- Text shaping used to repeat on every call: only the font-face and glyph
  outline lookups were cached, so measuring the same document again re-shaped
  every string. `TextMeasurer` now caches shaped runs by face and text, and the
  warm pass at 5,000 nodes dropped from 36-51 ms to 0.25-0.66 ms across three
  runs (`cargo test` covers it: the same run is shaped once whatever the font
  size or caller). A document that repeats strings also shapes fewer runs during
  SVG generation; the synthetic document uses unique labels, so its SVG pass is
  unchanged.
- The first process pays a one-off system font scan (171 ms here) that later
  runs on the same machine do not repeat. Compare runs started the same way.
- The 9 CLI integration tests and 193 unit tests pass on this baseline
  (`cargo test --offline`).

## Not measured

Frame time and GPU rasterization need a live GPUI window. Opening one would put
a window on the user's desktop, so this baseline stays headless and does not
claim frame rates; the Web editor's browser numbers live in
[../canvas-perf-browser.md](../canvas-perf-browser.md).
